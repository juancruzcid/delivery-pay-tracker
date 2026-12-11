DROP POLICY IF EXISTS "Public read" ON public.payments;
CREATE POLICY "Admin read" ON public.payments FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin'::app_role)));
DROP POLICY IF EXISTS "payment-docs read" ON storage.objects;
CREATE POLICY "payment-docs admin read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'payment-docs' AND (select public.has_role((select auth.uid()), 'admin'::app_role)));