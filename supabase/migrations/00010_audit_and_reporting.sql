-- 00010_audit_and_reporting.sql
-- Append-only Audit Logs + Financial & Dashboard Reporting RPCs

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  old_data JSONB,
  new_data JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_business_date ON public.audit_logs(business_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'audit.view'));

-- Prevent UPDATE or DELETE on audit_logs (append-only)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted.';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Helper to insert audit log safely
CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_business_id UUID,
  p_action TEXT,
  p_entity_type TEXT,
  p_entity_id UUID DEFAULT NULL,
  p_old_data JSONB DEFAULT NULL,
  p_new_data JSONB DEFAULT NULL,
  p_metadata JSONB DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (business_id, actor_id, action, entity_type, entity_id, old_data, new_data, metadata)
  VALUES (p_business_id, auth.uid(), p_action, p_entity_type, p_entity_id, p_old_data, p_new_data, p_metadata);
END;
$$;

-- Dashboard Summary RPC
CREATE OR REPLACE FUNCTION public.get_dashboard_summary(p_business_id UUID, p_date DATE DEFAULT CURRENT_DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sales_today NUMERIC(18, 2);
  v_orders_count INT;
  v_expenses_today NUMERIC(18, 2);
  v_cogs_today NUMERIC(18, 2);
  v_critical_stock_count INT;
  v_open_shifts_count INT;
BEGIN
  IF NOT public.has_permission(p_business_id, 'dashboard.view') THEN
    RAISE EXCEPTION 'Permission denied: dashboard.view';
  END IF;

  SELECT COALESCE(SUM(total_amount), 0), COUNT(*), COALESCE(SUM(total_cogs), 0)
  INTO v_sales_today, v_orders_count, v_cogs_today
  FROM public.orders
  WHERE business_id = p_business_id
    AND status = 'completed'
    AND (completed_at AT TIME ZONE 'Asia/Jakarta')::DATE = p_date;

  SELECT COALESCE(SUM(amount), 0)
  INTO v_expenses_today
  FROM public.financial_transactions
  WHERE business_id = p_business_id
    AND tx_type = 'expense'
    AND tx_date = p_date;

  SELECT COUNT(*)
  INTO v_critical_stock_count
  FROM public.ingredients i
  LEFT JOIN public.inventory_balances ib ON ib.ingredient_id = i.id AND ib.business_id = i.business_id
  WHERE i.business_id = p_business_id
    AND i.is_active = TRUE
    AND COALESCE(ib.quantity_on_hand, 0) <= i.min_stock;

  SELECT COUNT(*)
  INTO v_open_shifts_count
  FROM public.cash_sessions
  WHERE business_id = p_business_id
    AND status = 'open';

  RETURN jsonb_build_object(
    'sales_today', v_sales_today,
    'orders_count', v_orders_count,
    'cogs_today', v_cogs_today,
    'expenses_today', v_expenses_today,
    'estimated_profit', v_sales_today - v_cogs_today - v_expenses_today,
    'critical_stock_count', v_critical_stock_count,
    'open_shifts_count', v_open_shifts_count
  );
END;
$$;

-- Trial Balance RPC
CREATE OR REPLACE FUNCTION public.get_trial_balance(p_business_id UUID, p_as_of DATE DEFAULT CURRENT_DATE)
RETURNS TABLE (
  account_id UUID,
  code TEXT,
  name TEXT,
  account_type public.account_type,
  normal_balance public.normal_balance,
  total_debit NUMERIC(18, 2),
  total_credit NUMERIC(18, 2),
  balance NUMERIC(18, 2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_permission(p_business_id, 'accounting.view') THEN
    RAISE EXCEPTION 'Permission denied: accounting.view';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.code,
    a.name,
    a.account_type,
    a.normal_balance,
    COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.debit ELSE 0 END), 0)::NUMERIC(18, 2) AS total_debit,
    COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.credit ELSE 0 END), 0)::NUMERIC(18, 2) AS total_credit,
    CASE
      WHEN a.normal_balance = 'debit' THEN (COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.debit ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.credit ELSE 0 END), 0))::NUMERIC(18, 2)
      ELSE (COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.credit ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.debit ELSE 0 END), 0))::NUMERIC(18, 2)
    END AS balance
  FROM public.accounts a
  LEFT JOIN public.journal_lines jl ON jl.account_id = a.id AND jl.business_id = a.business_id
  LEFT JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    AND je.status = 'posted'
    AND je.entry_date <= p_as_of
  WHERE a.business_id = p_business_id
    AND a.is_active = TRUE
  GROUP BY a.id, a.code, a.name, a.account_type, a.normal_balance
  ORDER BY a.code;
END;
$$;
