import { createServerFn } from "@tanstack/react-start";

// Vista de visitantes: solo fecha, primer palabra del cliente y estado. Sin montos ni archivos.
export const listarPublico = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("payments")
    .select("id, fecha, cliente, estado_envio, retira, created_at, updated_at")
    .order("fecha", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error("No se pudo cargar la lista");
  return (data ?? []).map((p) => ({
    ...p,
    cliente: (p.cliente ?? "").trim().split(/\s+/)[0] ?? "",
    monto: 0, subtotal: 0, envio: 0, transferencia: 0, efectivo: 0, recibo: false,
    observaciones: null, recibo_pdf_path: null, transferencia_pdf_path: null,
  }));
});
