-- 00020_shared_shift_and_cash.sql
-- Shared Shift & Cash: one active operational shift per business_id (Asia/Jakarta)

-- 1. Add operational_date to cash_sessions (Asia/Jakarta)
ALTER TABLE public.cash_sessions
  ADD COLUMN IF NOT EXISTS operational_date DATE;

UPDATE public.cash_sessions
SET operational_date = (opened_at AT TIME ZONE 'Asia/Jakarta')::DATE
WHERE operational_date IS NULL;

ALTER TABLE public.cash_sessions
  ALTER COLUMN operational_date SET DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
  ALTER COLUMN operational_date SET NOT NULL;

-- 2. Replace per-PIC active shift constraint with per-business active shift constraint
DROP INDEX IF EXISTS public.idx_one_active_shift_per_pic;

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_shift_per_business
  ON public.cash_sessions(business_id)
  WHERE status = 'open';

-- 3. Update RLS policy so all authorized Shift & Kas accounts in the business can view shared shifts
DROP POLICY IF EXISTS "cash_sessions_select" ON public.cash_sessions;
CREATE POLICY "cash_sessions_select" ON public.cash_sessions
  FOR SELECT TO authenticated
  USING (
    pic_user_id = auth.uid()
    OR public.has_permission(business_id, 'shifts.open')
    OR public.has_permission(business_id, 'shifts.close')
    OR public.has_permission(business_id, 'shifts.reconcile')
  );

-- 4. Atomic Open Shared Shift
CREATE OR REPLACE FUNCTION public.open_shift_atomic(
  p_business_id UUID,
  p_opening_cash NUMERIC(18, 2),
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_id UUID;
  v_existing RECORD;
  v_op_date DATE;
BEGIN
  IF NOT public.has_permission(p_business_id, 'shifts.open') THEN
    RAISE EXCEPTION 'Permission denied: shifts.open';
  END IF;

  IF p_opening_cash < 0 THEN
    RAISE EXCEPTION 'Opening cash cannot be negative.';
  END IF;

  v_op_date := (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;

  -- Check if an active shift already exists for this business
  SELECT id, operational_date INTO v_existing
  FROM public.cash_sessions
  WHERE business_id = p_business_id AND status = 'open'
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.operational_date < v_op_date THEN
      RAISE EXCEPTION 'Shift tanggal % masih aktif dan belum ditutup. Tutup shift sebelumnya terlebih dahulu sebelum membuka shift hari baru.', v_existing.operational_date;
    ELSE
      RAISE EXCEPTION 'Shift kasir untuk bisnis ini sudah aktif.';
    END IF;
  END IF;

  BEGIN
    INSERT INTO public.cash_sessions (
      business_id, pic_user_id, operational_date, status, opening_cash, expected_cash, notes
    )
    VALUES (
      p_business_id, auth.uid(), v_op_date, 'open', p_opening_cash, p_opening_cash, p_notes
    )
    RETURNING id INTO v_session_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Shift kasir untuk bisnis ini sudah aktif.';
  END;

  PERFORM public.write_audit_log(
    p_business_id,
    'shift.open',
    'cash_session',
    v_session_id,
    NULL,
    jsonb_build_object(
      'opening_cash', p_opening_cash,
      'operational_date', v_op_date,
      'opened_by', auth.uid()
    )
  );

  RETURN v_session_id;
END;
$$;

-- 5. Atomic Close Shared Shift
CREATE OR REPLACE FUNCTION public.close_shift_atomic(
  p_business_id UUID,
  p_session_id UUID,
  p_physical_cash_count NUMERIC(18, 2),
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.cash_sessions%ROWTYPE;
  v_expected NUMERIC(18, 2);
  v_discrepancy NUMERIC(18, 2);
BEGIN
  IF NOT public.has_permission(p_business_id, 'shifts.close') THEN
    RAISE EXCEPTION 'Permission denied: shifts.close';
  END IF;

  SELECT * INTO v_session
  FROM public.cash_sessions
  WHERE id = p_session_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shift not found.';
  END IF;

  IF v_session.status = 'closed' THEN
    RAISE EXCEPTION 'Shift is already closed.';
  END IF;

  v_expected := v_session.opening_cash + v_session.cash_in_total - v_session.cash_out_total;
  v_discrepancy := p_physical_cash_count - v_expected;

  UPDATE public.cash_sessions
  SET status = 'closed',
      expected_cash = v_expected,
      physical_cash_count = p_physical_cash_count,
      discrepancy = v_discrepancy,
      notes = COALESCE(p_notes, notes),
      closed_at = NOW(),
      closed_by = auth.uid()
  WHERE id = p_session_id;

  PERFORM public.write_audit_log(
    p_business_id,
    'shift.close',
    'cash_session',
    p_session_id,
    NULL,
    jsonb_build_object(
      'expected_cash', v_expected,
      'physical_cash_count', p_physical_cash_count,
      'discrepancy', v_discrepancy,
      'closed_by', auth.uid()
    )
  );

  RETURN jsonb_build_object(
    'expected_cash', v_expected,
    'physical_cash_count', p_physical_cash_count,
    'discrepancy', v_discrepancy
  );
END;
$$;

-- 6. Update record_payment_atomic to attach cash payments to the business's shared open shift
CREATE OR REPLACE FUNCTION public.record_payment_atomic(
  p_business_id UUID,
  p_order_id UUID,
  p_payment_method public.payment_method,
  p_amount NUMERIC(18, 2),
  p_reference_number TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_session_id UUID;
  v_payment_id UUID;
  v_existing_id UUID;
  v_debit_account_id UUID;
  v_credit_account_id UUID;
BEGIN
  IF NOT public.has_permission(p_business_id, 'payments.create') THEN
    RAISE EXCEPTION 'Permission denied: payments.create';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.payments
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing_id; END IF;
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot process payment for a cancelled order.';
  END IF;

  IF p_amount <= 0 OR (v_order.paid_amount + p_amount) > v_order.total_amount THEN
    RAISE EXCEPTION 'Invalid payment amount. Remaining balance: %', (v_order.total_amount - v_order.paid_amount);
  END IF;

  -- If cash, require active shared shift for the business
  IF p_payment_method = 'cash' THEN
    SELECT id INTO v_session_id
    FROM public.cash_sessions
    WHERE business_id = p_business_id AND status = 'open'
    ORDER BY opened_at DESC
    LIMIT 1
    FOR UPDATE;

    IF v_session_id IS NULL THEN
      RAISE EXCEPTION 'An open cash shift is required to accept cash payments.';
    END IF;
  END IF;

  INSERT INTO public.payments (
    business_id, order_id, payment_method, amount, status, reference_number, idempotency_key, processed_by
  )
  VALUES (
    p_business_id, p_order_id, p_payment_method, p_amount, 'verified', p_reference_number, p_idempotency_key, auth.uid()
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.orders
  SET paid_amount = paid_amount + p_amount
  WHERE id = p_order_id;

  -- Update cash session ONLY for cash payments
  IF p_payment_method = 'cash' THEN
    UPDATE public.cash_sessions
    SET cash_in_total = cash_in_total + p_amount,
        expected_cash = opening_cash + (cash_in_total + p_amount) - cash_out_total
    WHERE id = v_session_id;

    INSERT INTO public.cash_movements (
      business_id, cash_session_id, movement_type, amount, description, reference_type, reference_id, created_by
    )
    VALUES (
      p_business_id, v_session_id, 'order_cash', p_amount, 'Pembayaran tunai ' || v_order.order_number, 'payment', v_payment_id, auth.uid()
    );
  END IF;

  -- Accounting: Debit Cash/Bank/QRIS Clearing, Credit Customer Advances
  v_debit_account_id := CASE p_payment_method
    WHEN 'cash' THEN public.get_system_account_id(p_business_id, 'CASH')
    WHEN 'qris' THEN public.get_system_account_id(p_business_id, 'QRIS_CLEARING')
    WHEN 'bank_transfer' THEN public.get_system_account_id(p_business_id, 'BANK')
  END;
  v_credit_account_id := public.get_system_account_id(p_business_id, 'CUSTOMER_ADVANCES');

  PERFORM public.create_and_post_system_journal(
    p_business_id,
    (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE,
    'Pembayaran pesanan ' || v_order.order_number || ' (' || p_payment_method::TEXT || ')',
    'payment',
    v_payment_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_debit_account_id, 'debit', p_amount, 'credit', 0, 'description', 'Penerimaan pembayaran'),
      jsonb_build_object('account_id', v_credit_account_id, 'debit', 0, 'credit', p_amount, 'description', 'Uang muka / pembayaran pesanan')
    )
  );

  PERFORM public.write_audit_log(p_business_id, 'payment.record', 'payment', v_payment_id, NULL,
    jsonb_build_object('order_id', p_order_id, 'method', p_payment_method, 'amount', p_amount, 'cash_session_id', v_session_id));

  RETURN v_payment_id;
END;
$$;
