-- 00017_product_categories_rls_and_audit.sql
-- Restrict product_categories write/delete to Owner role only, and add audit logging

DROP POLICY IF EXISTS "product_categories_write" ON public.product_categories;

CREATE POLICY "product_categories_insert_owner" ON public.product_categories
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.business_members bm
      WHERE bm.business_id = product_categories.business_id
        AND bm.user_id = auth.uid()
        AND bm.is_active = TRUE
        AND bm.role = 'owner'
    )
  );

CREATE POLICY "product_categories_update_owner" ON public.product_categories
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.business_members bm
      WHERE bm.business_id = product_categories.business_id
        AND bm.user_id = auth.uid()
        AND bm.is_active = TRUE
        AND bm.role = 'owner'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.business_members bm
      WHERE bm.business_id = product_categories.business_id
        AND bm.user_id = auth.uid()
        AND bm.is_active = TRUE
        AND bm.role = 'owner'
    )
  );

CREATE POLICY "product_categories_delete_owner" ON public.product_categories
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.business_members bm
      WHERE bm.business_id = product_categories.business_id
        AND bm.user_id = auth.uid()
        AND bm.is_active = TRUE
        AND bm.role = 'owner'
    )
  );

-- Audit log trigger for product_categories
CREATE OR REPLACE FUNCTION public.audit_product_categories()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      NEW.business_id,
      'product_category.create',
      'product_category',
      NEW.id,
      NULL,
      to_jsonb(NEW),
      NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.write_audit_log(
      NEW.business_id,
      'product_category.update',
      'product_category',
      NEW.id,
      to_jsonb(OLD),
      to_jsonb(NEW),
      NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.write_audit_log(
      OLD.business_id,
      'product_category.delete',
      'product_category',
      OLD.id,
      to_jsonb(OLD),
      NULL,
      NULL
    );
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_categories_audit ON public.product_categories;
CREATE TRIGGER trg_product_categories_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.product_categories
  FOR EACH ROW EXECUTE FUNCTION public.audit_product_categories();
