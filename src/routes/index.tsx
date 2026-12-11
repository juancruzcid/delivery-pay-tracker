import { listarPublico } from "@/lib/publico.functions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Plus, Search, Calendar, FileText, Trash2, Download, X, Check, Pencil, Gauge, Users, Package } from "lucide-react";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

const ENVIO_PCT = 0.05;
import { supabase } from "@/integrations/supabase/client";
import { analizarPedidos } from "@/lib/productos.functions";

export const Route = createFileRoute("/")({
  component: Index,
});

type EstadoEnvio = "retiro" | "pendiente" | "enviado";

type Payment = {
  id: string;
  fecha: string;
  cliente: string;
  subtotal: number;
  envio: number;
  monto: number;
  retira: boolean;
  estado_envio: EstadoEnvio;
  recibo: boolean;
  transferencia: number;
  efectivo: number;
  observaciones: string | null;
  recibo_pdf_path: string | null;
  transferencia_pdf_path: string | null;
};

const ESTADO_LABEL: Record<EstadoEnvio, string> = {
  retiro: "Retirado",
  pendiente: "Pendiente",
  enviado: "Enviado",
};

const ESTADO_CLASS: Record<EstadoEnvio, string> = {
  retiro: "bg-success/15 text-success border-success/30",
  pendiente: "bg-warning/15 text-warning border-warning/30",
  enviado: "bg-success/15 text-success border-success/30",
};


const BUCKET = "payment-docs";

const fmtMoney = (n: number) =>
  new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);

const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

function Index() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [missingDocsOnly, setMissingDocsOnly] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showBackup, setShowBackup] = useState(false);


  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setCanEdit(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setCanEdit(!!session));
    return () => sub.subscription.unsubscribe();
  }, []);


  const isMissingDocs = (p: Payment) => {
    if (!p.recibo_pdf_path) return true;
    if (Number(p.transferencia) > 0 && !p.transferencia_pdf_path) return true;
    return false;
  };


  const load = async () => {
    setLoading(true);
    const { data: ses } = await supabase.auth.getSession();
    if (!ses.session) {
      try { setPayments((await listarPublico()) as Payment[]); } catch (e) { console.error(e); setPayments([]); }
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("payments")
      .select("*")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) console.error(error);
    setPayments((data as Payment[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [canEdit]);

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (search && !p.cliente.toLowerCase().includes(search.toLowerCase())) return false;
      if (dateFilter && p.fecha !== dateFilter) return false;
      if (monthFilter && !p.fecha.startsWith(monthFilter)) return false;
      if (missingDocsOnly && !isMissingDocs(p)) return false;
      if (pendingOnly && p.estado_envio !== "pendiente") return false;
      return true;
    });
  }, [payments, search, dateFilter, monthFilter, missingDocsOnly, pendingOnly]);

  const missingDocsCount = useMemo(() => payments.filter(isMissingDocs).length, [payments]);
  const pendingCount = useMemo(() => payments.filter((p) => p.estado_envio === "pendiente").length, [payments]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, p) => {
        acc.vendido += Number(p.subtotal);
        acc.envios += Number(p.envio);
        return acc;
      },
      { vendido: 0, envios: 0 }
    );
  }, [filtered]);

  const months = useMemo(() => {
    const set = new Set(payments.map((p) => p.fecha.slice(0, 7)));
    return Array.from(set).sort().reverse();
  }, [payments]);

  const clientes = useMemo(() => {
    const set = new Set(payments.map((p) => p.cliente).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [payments]);

  const setEstado = async (p: Payment, estado: EstadoEnvio) => {
    const patch = { estado_envio: estado, retira: estado === "retiro" };
    const { error } = await supabase.from("payments").update(patch).eq("id", p.id);
    if (!error) setPayments((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
  };


  const remove = async (p: Payment) => {
    if (!confirm(`¿Eliminar el pago de ${p.cliente}?`)) return;
    const paths = [p.recibo_pdf_path, p.transferencia_pdf_path].filter(Boolean) as string[];
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    await supabase.from("payments").delete().eq("id", p.id);
    setPayments((prev) => prev.filter((x) => x.id !== p.id));
  };

  const downloadPdf = async (path: string) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
    if (error || !data) {
      alert("No se pudo generar el enlace.");
      return;
    }
    window.open(data.signedUrl, "_blank");
  };

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-[1600px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">Registro de Pagos</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Cargá y buscá los pagos de los pedidos que repartís.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <>
                <Link
                  to="/clientes"
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent"
                >
                  <Users className="h-4 w-4" /> Clientes
                </Link>
                <Link
                  to="/productos"
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent"
                >
                  <Package className="h-4 w-4" /> Productos
                </Link>
                <Link
                  to="/uso"
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent"
                >
                  <Gauge className="h-4 w-4" /> Uso del plan
                </Link>
                <button
                  onClick={() => setShowReport(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent"
                >
                  <FileText className="h-4 w-4" /> Informe mensual
                </button>
                <button
                  onClick={() => setShowBackup(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent"
                >
                  <Download className="h-4 w-4" /> Backup mensual
                </button>
                <button

                  onClick={() => {
                    setEditing(null);
                    setShowForm(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  <Plus className="h-4 w-4" /> Nuevo pago
                </button>
                <button
                  onClick={() => supabase.auth.signOut()}
                  className="rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium text-muted-foreground hover:bg-accent"
                >
                  Salir
                </button>
              </>
            ) : (
              <a
                href="/auth"
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
              >
                Ingresar
              </a>
            )}
          </div>
        </div>


        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard label="VENDIDO" amount={totals.vendido} />
          <SummaryCard label="ENVÍOS" amount={totals.envios} color="info" />
          <SummaryCard label="TOTAL" amount={totals.vendido + totals.envios} color="success" />
          <SummaryCard label="CANTIDAD" amount={filtered.length} isCount />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Buscar por cliente..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-border bg-card py-2.5 pl-10 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
            />
          </div>
          <div className="relative">
            <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full rounded-lg border border-border bg-card py-2.5 pl-10 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
            />
          </div>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="w-full rounded-lg border border-border bg-card px-3 py-2.5 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
          >
            <option value="">Todos los meses</option>
            {months.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMissingDocsOnly((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              missingDocsOnly
                ? "border-warning/40 bg-warning/15 text-warning"
                : "border-border bg-card text-muted-foreground hover:bg-accent"
            }`}
            title="Muestra solo pagos con transferencia que no tienen recibo o comprobante cargado"
          >
            <FileText className="h-3.5 w-3.5" />
            {missingDocsOnly ? "Mostrando faltantes" : "Faltan documentos"}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              missingDocsCount > 0 ? "bg-warning text-warning-foreground" : "bg-muted text-muted-foreground"
            }`}>
              {missingDocsCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setPendingOnly((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              pendingOnly
                ? "border-warning/40 bg-warning/15 text-warning"
                : "border-border bg-card text-muted-foreground hover:bg-accent"
            }`}
            title="Muestra solo pedidos con estado Pendiente"
          >
            {pendingOnly ? "Mostrando pendientes" : "Envíos pendientes"}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              pendingCount > 0 ? "bg-warning text-warning-foreground" : "bg-muted text-muted-foreground"
            }`}>
              {pendingCount}
            </span>
          </button>
        </div>


        <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                  <th className="px-4 py-3 text-center">Estado</th>
                  <th className="px-4 py-3 text-right">Transferencia</th>
                  <th className="px-4 py-3 text-right">Efectivo</th>
                  <th className="px-4 py-3">Observaciones</th>
                  <th className="px-4 py-3 text-center">Documentos</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="font-mono tabular">
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">Cargando...</td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">No hay pagos registrados.</td></tr>
                ) : (
                  filtered.map((p) => (
                    <tr key={p.id} className={`border-b border-border last:border-0 hover:bg-muted/30 ${isMissingDocs(p) ? "bg-warning/5" : ""}`}>
                      <td className="whitespace-nowrap px-4 py-3">{fmtDate(p.fecha)}</td>
                      <td className="px-4 py-3 font-sans font-medium">{p.cliente}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">$ {fmtMoney(p.monto)}</td>
                      <td className="px-4 py-3 text-center">
                        {canEdit ? (
                          <select
                            value={p.estado_envio}
                            onChange={(e) => setEstado(p, e.target.value as EstadoEnvio)}
                            className={`rounded-md border px-2 py-1 text-xs font-sans font-semibold outline-none ${ESTADO_CLASS[p.estado_envio]}`}
                          >
                            <option value="retiro">Retirado</option>
                            <option value="pendiente">Pendiente</option>
                            <option value="enviado">Enviado</option>
                          </select>
                        ) : (
                          <span className={`inline-block rounded-md border px-2 py-1 text-xs font-sans font-semibold ${ESTADO_CLASS[p.estado_envio]}`}>
                            {ESTADO_LABEL[p.estado_envio]}
                          </span>
                        )}
                      </td>


                      <td className="whitespace-nowrap px-4 py-3 text-right text-info">
                        {p.transferencia > 0 ? `$ ${fmtMoney(p.transferencia)}` : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-success">
                        {p.efectivo > 0 ? `$ ${fmtMoney(p.efectivo)}` : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="w-[220px] min-w-[180px] max-w-[260px] whitespace-normal break-words px-4 py-3 font-sans text-xs leading-snug text-muted-foreground">
                        {p.observaciones || <span className="text-muted-foreground/50">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-center gap-1">
                          {p.recibo_pdf_path && (
                            <button
                              onClick={() => downloadPdf(p.recibo_pdf_path!)}
                              title="Descargar pedido"
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
                            >
                              <FileText className="h-3 w-3" /> Pedido
                            </button>

                          )}
                          {p.transferencia_pdf_path && (
                            <button
                              onClick={() => downloadPdf(p.transferencia_pdf_path!)}
                              title="Descargar transferencia"
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
                            >
                              <Download className="h-3 w-3" /> Transf.
                            </button>
                          )}
                          {!p.recibo_pdf_path && !p.transferencia_pdf_path && (
                            <span className="text-muted-foreground/50">—</span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right">
                        {canEdit && (
                          <>
                            <button
                              onClick={() => { setEditing(p); setShowForm(true); }}
                              className="mr-1 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                              title="Editar"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => remove(p)}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              title="Eliminar"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </td>

                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? "registro" : "registros"}
        </p>

        {canEdit && <MonthlyCharts payments={payments} />}
      </div>

      {showForm && (
        <PaymentForm
          initial={editing}
          clientes={clientes}
          onClose={() => setShowForm(false)}
          onSaved={() => { setShowForm(false); load(); }}
        />
      )}

      {showReport && (
        <MonthlyReport
          payments={payments}
          months={months}
          defaultMonth={monthFilter || months[0] || new Date().toISOString().slice(0, 7)}
          onClose={() => setShowReport(false)}
        />
      )}

      {showBackup && (
        <BackupModal
          payments={payments}
          months={months}
          defaultMonth={monthFilter || months[0] || new Date().toISOString().slice(0, 7)}
          onClose={() => setShowBackup(false)}
        />
      )}



    </div>
  );
}

function SummaryCard({
  label,
  amount,
  color,
  isCount,
}: {
  label: string;
  amount: number;
  color?: "info" | "success";
  isCount?: boolean;
}) {
  const colorClass = color === "info" ? "text-info" : color === "success" ? "text-success" : "text-foreground";
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-2 font-mono text-2xl font-bold tabular ${colorClass}`}>
        {isCount ? amount : `$ ${fmtMoney(amount)}`}
      </div>
    </div>
  );
}

function MonthlyCharts({ payments }: { payments: Payment[] }) {
  const data = useMemo(() => {
    const map = new Map<string, { mes: string; vendido: number; envios: number; cantidad: number }>();
    for (const p of payments) {
      const key = p.fecha.slice(0, 7);
      const row = map.get(key) ?? { mes: key, vendido: 0, envios: 0, cantidad: 0 };
      row.vendido += Number(p.subtotal) || 0;
      row.envios += Number(p.envio) || 0;
      row.cantidad += 1;
      map.set(key, row);
    }
    return Array.from(map.values()).sort((a, b) => a.mes.localeCompare(b.mes));
  }, [payments]);

  if (data.length === 0) return null;

  const formatMes = (m: string) => {
    const [y, mm] = m.split("-");
    return `${mm}/${y.slice(2)}`;
  };
  const tooltipMoney = (v: number) => `$ ${fmtMoney(v)}`;

  return (
    <div className="mt-10">
      <h2 className="text-lg font-semibold text-foreground">Resumen mensual</h2>
      <p className="mt-1 text-sm text-muted-foreground">Evolución mes a mes de todos los pagos registrados.</p>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ChartCard title="Vendido por mes">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="mes" tickFormatter={formatMes} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} width={60} />
              <Tooltip formatter={tooltipMoney} labelFormatter={formatMes} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
              <Bar dataKey="vendido" fill="var(--primary)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Envíos por mes">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="mes" tickFormatter={formatMes} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} width={60} />
              <Tooltip formatter={tooltipMoney} labelFormatter={formatMes} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
              <Bar dataKey="envios" fill="var(--info)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Pedidos por mes">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="mes" tickFormatter={formatMes} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} width={40} />
              <Tooltip labelFormatter={formatMes} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
              <Line type="monotone" dataKey="cantidad" stroke="var(--success)" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function PaymentForm({
  initial,
  clientes,
  onClose,
  onSaved,
}: {
  initial: Payment | null;
  clientes: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [fecha, setFecha] = useState(initial?.fecha ?? today);
  const [cliente, setCliente] = useState(initial?.cliente ?? "");
  const [subtotal, setSubtotal] = useState<string>(initial ? String(initial.subtotal) : "");
  const [estadoEnvio, setEstadoEnvio] = useState<EstadoEnvio>(initial?.estado_envio ?? "pendiente");
  const retira = estadoEnvio === "retiro";
  const [transferencia, setTransferencia] = useState<string>(initial ? String(initial.transferencia) : "");
  const [efectivo, setEfectivo] = useState<string>(initial ? String(initial.efectivo) : "");
  const [observaciones, setObservaciones] = useState(initial?.observaciones ?? "");
  const [reciboFile, setReciboFile] = useState<File | null>(null);
  const [transfFile, setTransfFile] = useState<File | null>(null);
  const [reciboPath, setReciboPath] = useState<string | null>(initial?.recibo_pdf_path ?? null);
  const [transfPath, setTransfPath] = useState<string | null>(initial?.transferencia_pdf_path ?? null);
  const [saving, setSaving] = useState(false);

  const subtotalNum = Number(subtotal) || 0;
  const envioAuto = Math.round(subtotalNum * ENVIO_PCT * 100) / 100;
  const [envioManual, setEnvioManual] = useState<string | null>(
    initial && !initial.retira && Math.abs(Number(initial.envio) - Math.round(Number(initial.subtotal) * ENVIO_PCT * 100) / 100) > 0.001
      ? String(initial.envio)
      : null
  );
  const envio = retira ? 0 : envioManual !== null ? (Number(envioManual) || 0) : envioAuto;
  const total = subtotalNum + envio;

  const uploadFile = async (file: File, prefix: string): Promise<string | null> => {
    const ext = file.name.split(".").pop() || "pdf";
    const path = `${prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
    if (error) {
      alert("Error subiendo archivo: " + error.message);
      return null;
    }
    return path;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente.trim()) return alert("Ingresá el nombre del cliente");
    setSaving(true);

    let newReciboPath = reciboPath;
    let newTransfPath = transfPath;

    if (reciboFile) {
      const p = await uploadFile(reciboFile, "recibo");
      if (p) {
        if (reciboPath) await supabase.storage.from(BUCKET).remove([reciboPath]);
        newReciboPath = p;
      }
    }
    if (transfFile) {
      const p = await uploadFile(transfFile, "transferencia");
      if (p) {
        if (transfPath) await supabase.storage.from(BUCKET).remove([transfPath]);
        newTransfPath = p;
      }
    }

    const payload = {
      fecha,
      cliente: cliente.trim(),
      subtotal: Number(subtotal) || 0,
      envio: retira ? 0 : (Number(envio) || 0),
      monto: total,
      retira,
      estado_envio: estadoEnvio,
      transferencia: Number(transferencia) || 0,
      efectivo: Number(efectivo) || 0,
      observaciones: observaciones.trim() || null,
      recibo_pdf_path: newReciboPath,
      transferencia_pdf_path: newTransfPath,
    };

    const { error } = initial
      ? await supabase.from("payments").update(payload).eq("id", initial.id)
      : await supabase.from("payments").insert(payload);

    setSaving(false);
    if (error) {
      alert("Error al guardar: " + error.message);
      return;
    }
    if (newReciboPath) {
      void analizarPedidos().catch(() => {});
    }
    onSaved();
  };

  const removeReciboPdf = async () => {
    if (reciboPath) await supabase.storage.from(BUCKET).remove([reciboPath]);
    setReciboPath(null);
    setReciboFile(null);
  };
  const removeTransfPdf = async () => {
    if (transfPath) await supabase.storage.from(BUCKET).remove([transfPath]);
    setTransfPath(null);
    setTransfFile(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-foreground/40 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="mt-8 w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{initial ? "Editar pago" : "Nuevo pago"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-accent">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Fecha">
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required className="input" />
          </Field>
          <Field label="Cliente">
            <input
              type="text"
              value={cliente}
              onChange={(e) => setCliente(e.target.value)}
              required
              className="input"
              placeholder="Nombre"
              list="clientes-list"
              autoComplete="off"
            />
            <datalist id="clientes-list">
              {clientes.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Subtotal">
            <input type="number" step="0.01" value={subtotal} onChange={(e) => setSubtotal(e.target.value)} className="input tabular" placeholder="0.00" />
          </Field>
          <Field label={`Envío (${Math.round(ENVIO_PCT * 100)}% autom., editable)`}>
            {retira ? (
              <div className="input tabular flex items-center bg-muted/40 text-muted-foreground">Retira</div>
            ) : (
              <input
                type="number"
                step="0.01"
                value={envioManual !== null ? envioManual : String(envioAuto)}
                onChange={(e) => setEnvioManual(e.target.value)}
                onDoubleClick={() => setEnvioManual(null)}
                title="Doble clic para volver al 5% automático"
                className="input tabular"
                placeholder="0.00"
              />
            )}
          </Field>
          <Field label="Estado de envío">
            <div className="flex gap-1 rounded-lg border border-border bg-background p-1">
              {(["retiro", "pendiente", "enviado"] as EstadoEnvio[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setEstadoEnvio(s)}
                  className={`flex-1 rounded-md px-2 py-1 text-xs font-semibold transition ${
                    estadoEnvio === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
                  }`}
                >
                  {ESTADO_LABEL[s]}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Total">
            <div className="input tabular flex items-center bg-muted/40 font-semibold">
              $ {fmtMoney(total)}
            </div>
          </Field>
          <Field label="Transferencia">
            <input type="number" step="0.01" value={transferencia} onChange={(e) => setTransferencia(e.target.value)} className="input tabular" placeholder="0.00" />
          </Field>
          <Field label="Efectivo">
            <input type="number" step="0.01" value={efectivo} onChange={(e) => setEfectivo(e.target.value)} className="input tabular" placeholder="0.00" />
          </Field>
        </div>

        <div className="mt-3">
          <Field label="Observaciones">
            <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} className="input min-h-[70px]" placeholder="Otros datos..." />
          </Field>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FileField label="PDF del pedido" existing={reciboPath} file={reciboFile} onFile={setReciboFile} onRemove={removeReciboPdf} />
          <FileField label="PDF de transferencia" existing={transfPath} file={transfFile} onFile={setTransfFile} onRemove={removeTransfPdf} />
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-accent">
            Cancelar
          </button>
          <button type="submit" disabled={saving} className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50">
            {saving ? "Guardando..." : initial ? "Guardar" : "Crear pago"}
          </button>
        </div>
      </form>

      <style>{`
        .input {
          width: 100%;
          border-radius: 0.5rem;
          border: 1px solid var(--border);
          background: var(--background);
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          outline: none;
        }
        .input:focus {
          border-color: var(--ring);
          box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 20%, transparent);
        }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>}
      {children}
    </label>
  );
}

function FileField({
  label,
  existing,
  file,
  onFile,
  onRemove,
}: {
  label: string;
  existing: string | null;
  file: File | null;
  onFile: (f: File | null) => void;
  onRemove: () => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {existing && !file ? (
        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          <span className="flex items-center gap-2 truncate">
            <FileText className="h-4 w-4 text-info" />
            <span className="truncate">Archivo cargado</span>
          </span>
          <button type="button" onClick={onRemove} className="text-destructive hover:opacity-70">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <input
          type="file"
          accept="application/pdf"
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground hover:file:opacity-90"
        />
      )}
    </div>
  );
}

function MonthlyReport({
  payments,
  months,
  defaultMonth,
  onClose,
}: {
  payments: Payment[];
  months: string[];
  defaultMonth: string;
  onClose: () => void;
}) {
  const [mes, setMes] = useState(defaultMonth);
  const [downloading, setDownloading] = useState(false);
  const rows = useMemo(
    () =>
      payments
        .filter((p) => p.fecha.startsWith(mes))
        .slice()
        .sort((a, b) => a.fecha.localeCompare(b.fecha)),
    [payments, mes]
  );
  const totalPedidos = rows.reduce((a, p) => a + (Number(p.subtotal) || 0), 0);
  const totalEnvios = rows.reduce((a, p) => a + (Number(p.envio) || 0), 0);
  const comision = Math.round(totalPedidos * ENVIO_PCT * 100) / 100;
  const comisionEnvios = Math.round((comision + totalEnvios) * 100) / 100;
  const mesLabel = (() => {
    const texto = new Intl.DateTimeFormat("es-AR", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${mes}-01T00:00:00Z`));
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  })();

  const descargarPDF = async () => {
    setDownloading(true);
    try {
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text(mesLabel, 14, 16);
      autoTable(doc, {
        startY: 23,
        showHead: "firstPage",
        showFoot: "lastPage",
        head: [["Fecha", "Cliente", "Pedido", "Envío"]],
        body: rows.map((p) => [
          fmtDate(p.fecha),
          p.cliente,
          `$ ${fmtMoney(Number(p.subtotal))}`,
          `$ ${fmtMoney(Number(p.envio))}`,
        ]),
        foot: [
          ["", "TOTALES", `$ ${fmtMoney(totalPedidos)}`, `$ ${fmtMoney(totalEnvios)}`],
          ["", `Comisión (${Math.round(ENVIO_PCT * 100)}% de pedidos)`, `$ ${fmtMoney(comision)}`, ""],
          ["", "Total comisión + envíos", `$ ${fmtMoney(comisionEnvios)}`, ""],
        ],
        styles: { fontSize: 9, cellPadding: 2.5 },
        headStyles: { fillColor: [30, 41, 59] },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
        columnStyles: { 2: { halign: "right" }, 3: { halign: "right" } },
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });
      doc.save(`informe-${mes}.pdf`);
    } catch (error) {
      console.error(error);
      window.alert("No se pudo generar el PDF. Intentá nuevamente.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-foreground/40 p-4 backdrop-blur-sm print:static print:bg-transparent print:p-0 printable-area">
      <div className="my-8 w-full max-w-3xl rounded-2xl border border-border bg-card p-6 shadow-xl print:my-0 print:border-0 print:shadow-none">
        <div className="no-print flex items-center justify-between gap-3 print:hidden">
          <h2 className="text-lg font-semibold">Informe mensual</h2>
          <div className="flex items-center gap-2">
            <select
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
            >
              {(months.includes(mes) ? months : [mes, ...months]).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={descargarPDF}
              disabled={downloading}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {downloading ? "Generando..." : "Descargar PDF"}
            </button>
            <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-accent">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mt-4">
          <h3 className="text-base font-semibold text-foreground">{mesLabel}</h3>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="py-2">Fecha</th>
                <th className="py-2">Cliente</th>
                <th className="py-2 text-right">Pedido</th>
                <th className="py-2 text-right">Envío</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular">
              {rows.length === 0 ? (
                <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">Sin registros en este mes.</td></tr>
              ) : (
                rows.map((p) => (
                  <tr key={p.id} className="border-b border-border/60">
                    <td className="whitespace-nowrap py-2">{fmtDate(p.fecha)}</td>
                    <td className="py-2 font-sans">{p.cliente}</td>
                    <td className="py-2 text-right">$ {fmtMoney(Number(p.subtotal))}</td>
                    <td className="py-2 text-right">$ {fmtMoney(Number(p.envio))}</td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border font-mono tabular font-bold">
                <td className="py-2" colSpan={2}>TOTALES</td>
                <td className="py-2 text-right">$ {fmtMoney(totalPedidos)}</td>
                <td className="py-2 text-right">$ {fmtMoney(totalEnvios)}</td>
              </tr>
            </tfoot>
          </table>

          <div className="mt-4 space-y-2 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">
                Comisión ({Math.round(ENVIO_PCT * 100)}% de pedidos)
              </span>
              <span className="font-mono tabular text-sm font-bold">$ {fmtMoney(comision)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">Envíos</span>
              <span className="font-mono tabular text-sm font-bold">$ {fmtMoney(totalEnvios)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-2">
              <span className="text-sm font-semibold text-foreground">Total comisión + envíos</span>
              <span className="font-mono tabular text-lg font-bold text-success">
                $ {fmtMoney(Math.round((comision + totalEnvios) * 100) / 100)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BackupModal({
  payments,
  months,
  defaultMonth,
  onClose,
}: {
  payments: Payment[];
  months: string[];
  defaultMonth: string;
  onClose: () => void;
}) {
  const [mes, setMes] = useState(defaultMonth);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      payments
        .filter((p) => p.fecha.startsWith(mes))
        .slice()
        .sort((a, b) => a.fecha.localeCompare(b.fecha)),
    [payments, mes]
  );

  const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  // Excel es-AR: separador decimal coma (el punto se interpreta como miles)
  const num = (v: unknown) => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2).replace(".", ",");

  const run = async () => {
    setBusy(true);
    setStatus("Preparando backup...");
    try {
      const JSZip = (await import("jszip")).default;
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      const zip = new JSZip();

      const header = [
        "Fecha", "Cliente", "Subtotal", "Envio", "Total", "Estado",
        "Transferencia", "Efectivo", "Observaciones", "PDF pedido", "PDF transferencia",
      ];
      const csv = [
        header.join(";"),
        ...rows.map((p) =>
          [
            csvCell(p.fecha), csvCell(p.cliente), num(p.subtotal), num(p.envio), num(p.monto),
            csvCell(ESTADO_LABEL[p.estado_envio]), num(p.transferencia), num(p.efectivo),
            csvCell(p.observaciones ?? ""), csvCell(p.recibo_pdf_path ?? ""), csvCell(p.transferencia_pdf_path ?? ""),
          ].join(";")
        ),
      ].join("\n");
      zip.file(`pedidos-${mes}.csv`, "\uFEFF" + csv);
      zip.file(`pedidos-${mes}.json`, JSON.stringify(rows, null, 2));

      const totalPedidos = Math.round(rows.reduce((a, p) => a + (Number(p.subtotal) || 0), 0) * 100) / 100;
      const totalEnvios = Math.round(rows.reduce((a, p) => a + (Number(p.envio) || 0), 0) * 100) / 100;
      const comision = Math.round(totalPedidos * ENVIO_PCT * 100) / 100;
      const comisionEnvios = Math.round((comision + totalEnvios) * 100) / 100;
      const informe = [
        `Informe mensual ${mes}`,
        "",
        ["Fecha", "Cliente", "Pedido", "Envio"].join(";"),
        ...rows.map((p) => [csvCell(p.fecha), csvCell(p.cliente), num(p.subtotal), num(p.envio)].join(";")),
        "",
        `Total pedidos;${num(totalPedidos)}`,
        `Total envios;${num(totalEnvios)}`,
        `Comision 5%;${num(comision)}`,
        `Comision + envios;${num(comisionEnvios)}`,
        `Cantidad de pedidos;${rows.length}`,
      ].join("\n");
      zip.file(`informe-${mes}.csv`, "\uFEFF" + informe);

      // ---- PDFs ----
      const pdfPedidos = new jsPDF({ orientation: "landscape" });
      pdfPedidos.setFontSize(14);
      pdfPedidos.text(`Pedidos ${mes}`, 14, 15);
      autoTable(pdfPedidos, {
        startY: 20,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [30, 41, 59] },
        head: [["Fecha", "Cliente", "Subtotal", "Envio", "Total", "Estado", "Transf.", "Efectivo", "Observaciones"]],
        body: rows.map((p) => [
          p.fecha, p.cliente, num(p.subtotal), num(p.envio), num(p.monto),
          ESTADO_LABEL[p.estado_envio], num(p.transferencia), num(p.efectivo), p.observaciones ?? "",
        ]),
      });
      zip.file(`pedidos-${mes}.pdf`, pdfPedidos.output("blob"));

      const pdfInforme = new jsPDF();
      pdfInforme.setFontSize(14);
      pdfInforme.text(`Informe mensual ${mes}`, 14, 15);
      autoTable(pdfInforme, {
        startY: 20,
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [30, 41, 59] },
        head: [["Fecha", "Cliente", "Pedido", "Envio"]],
        body: rows.map((p) => [p.fecha, p.cliente, num(p.subtotal), num(p.envio)]),
        foot: [
          ["", "Total pedidos", num(totalPedidos), ""],
          ["", "Total envios", num(totalEnvios), ""],
          ["", `Comision ${Math.round(ENVIO_PCT * 100)}%`, num(comision), ""],
          ["", "Comision + envios", num(comisionEnvios), ""],
          ["", "Cantidad de pedidos", String(rows.length), ""],
        ],
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      });
      zip.file(`informe-${mes}.pdf`, pdfInforme.output("blob"));


      const docs = zip.folder("documentos")!;
      const paths = rows.flatMap((p) =>
        [
          p.recibo_pdf_path ? { path: p.recibo_pdf_path, label: `${p.fecha}-${p.cliente}-pedido` } : null,
          p.transferencia_pdf_path ? { path: p.transferencia_pdf_path, label: `${p.fecha}-${p.cliente}-transferencia` } : null,
        ].filter(Boolean) as { path: string; label: string }[]
      );

      for (let i = 0; i < paths.length; i++) {
        setStatus(`Descargando documentos ${i + 1}/${paths.length}...`);
        const { data, error } = await supabase.storage.from(BUCKET).download(paths[i].path);
        if (error || !data) continue;
        const ext = paths[i].path.split(".").pop() || "pdf";
        const safe = paths[i].label.replace(/[^a-zA-Z0-9-_]+/g, "_");
        docs.file(`${safe}.${ext}`, data);
      }

      setStatus("Generando archivo...");
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-${mes}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus("Listo ✔");
    } catch (e) {
      setStatus("Error al generar el backup.");
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Backup mensual</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-accent">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Descarga un ZIP con los pedidos, los documentos adjuntos y el informe del mes elegido.
        </p>

        <label className="mt-5 block text-xs font-medium text-muted-foreground">Mes</label>
        <select
          value={mes}
          onChange={(e) => setMes(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
        >
          {(months.includes(mes) ? months : [mes, ...months]).map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>

        <p className="mt-3 text-sm text-muted-foreground">
          {rows.length} pedido{rows.length === 1 ? "" : "s"} en {mes}.
        </p>
        {status && <p className="mt-2 text-sm font-medium text-foreground">{status}</p>}

        <button
          onClick={run}
          disabled={busy || rows.length === 0}
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
        >
          <Download className="h-4 w-4" /> {busy ? "Generando..." : "Descargar backup"}
        </button>
      </div>
    </div>
  );
}
