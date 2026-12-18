-- Fix process_payment_atomic to use the business's shared open cash shift
-- instead of requiring pic_user_id = auth.uid().
-- Migration 00020 updated record_payment_atomic, but the frontend calls process_payment_atomic.

CREATE OR REPLACE FUNCTION public.process_payment_atomic(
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
  v_existing_id UUID;
  v_order public.orders%ROWTYPE;
  v_payment_id UUID;
  v_session_id UUID;
  v_debit_account_id UUID;
  v_credit_account_id UUID;
  v_journal_id UUID;
  v_cat_id UUID;
  v_tx_number TEXT;
BEGIN
  IF NOT public.has_permission(p_business_id, 'payments.process') THEN
    RAISE EXCEPTION 'Permission denied: payments.process';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.payments
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot process payment for a cancelled order.';
  END IF;

  IF p_amount <= 0 OR (v_order.paid_amount + p_amount) > v_order.total_amount THEN
    RAISE EXCEPTION 'Invalid payment amount. Remaining balance: %', (v_order.total_amount - v_order.paid_amount);
  END IF;

  -- If cash, require active shared shift for the business (regardless of who opened it)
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

  -- Accounting: Debit Cash/Bank/QRIS Clearing, Credit Customer Advances (until order is completed)
  v_debit_account_id := CASE p_payment_method
    WHEN 'cash' THEN public.get_system_account_id(p_business_id, 'CASH')
    WHEN 'qris' THEN public.get_system_account_id(p_business_id, 'QRIS_CLEARING')
    WHEN 'bank_transfer' THEN public.get_system_account_id(p_business_id, 'BANK')
  END;
  v_credit_account_id := public.get_system_account_id(p_business_id, 'CUSTOMER_ADVANCE');

  IF v_debit_account_id IS NOT NULL AND v_credit_account_id IS NOT NULL THEN
    v_journal_id := public.create_and_post_system_journal(
      p_business_id,
      CURRENT_DATE,
      'Penerimaan pembayaran ' || v_order.order_number || ' (' || p_payment_method || ')',
      'payment',
      v_payment_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_debit_account_id, 'debit', p_amount, 'credit', 0, 'description', 'Kas/Bank/QRIS masuk'),
        jsonb_build_object('account_id', v_credit_account_id, 'debit', 0, 'credit', p_amount, 'description', 'Uang muka pelanggan')
      )
    );
  END IF;

  -- Record in financial_transactions for FinancePage visibility
  SELECT id INTO v_cat_id
  FROM public.financial_categories
  WHERE business_id = p_business_id AND tx_type = 'income' AND name = 'Penjualan'
  LIMIT 1;

  IF v_cat_id IS NOT NULL THEN
    v_tx_number := 'INC-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);
    INSERT INTO public.financial_transactions (
      business_id, tx_number, tx_type, category_id, payment_method, amount, tx_date,
      description, source_type, source_id, journal_entry_id, created_by
    )
    VALUES (
      p_business_id, v_tx_number, 'income', v_cat_id, p_payment_method, p_amount, CURRENT_DATE,
      'Pembayaran order ' || v_order.order_number, 'payment', v_payment_id, v_journal_id, auth.uid()
    )
    ON CONFLICT (business_id, source_type, source_id) WHERE source_id IS NOT NULL DO NOTHING;
  END IF;

  PERFORM public.write_audit_log(p_business_id, 'payment.process', 'payment', v_payment_id, NULL, jsonb_build_object('order_id', p_order_id, 'amount', p_amount, 'method', p_payment_method));
  RETURN v_payment_id;
END;
$$;
