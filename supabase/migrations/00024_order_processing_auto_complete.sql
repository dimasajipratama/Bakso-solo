-- 00024_order_processing_auto_complete.sql
-- Order workflow: pending (Menunggu Pembayaran) -> processing (5 min, Sedang Diproses) -> completed (Selesai)
-- Server-side auto-complete with atomic locking, idempotency, and pg_cron scheduling.

-- 1. Add processing tracking columns to orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_duration_seconds INTEGER NOT NULL DEFAULT 300 CHECK (processing_duration_seconds > 0);

CREATE INDEX IF NOT EXISTS idx_orders_processing_due
  ON public.orders (status, processing_started_at)
  WHERE status = 'processing';

-- 2. Update process_payment_atomic:
--    Transition pending -> processing ONLY when total paid_amount >= total_amount.
--    Partial payments keep status = 'pending'.
--    Duplicate/extra payments on processing orders do NOT reset processing_started_at.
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
  v_new_paid_amount NUMERIC(18, 2);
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

  IF v_order.status = 'completed' THEN
    RAISE EXCEPTION 'Cannot process payment for a completed order.';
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

  v_new_paid_amount := v_order.paid_amount + p_amount;

  -- Transition pending -> processing when fully paid
  IF v_order.status = 'pending' AND v_new_paid_amount >= v_order.total_amount THEN
    UPDATE public.orders
    SET paid_amount = v_new_paid_amount,
        status = 'processing',
        processing_started_at = COALESCE(processing_started_at, NOW()),
        processing_duration_seconds = COALESCE(NULLIF(processing_duration_seconds, 0), 300)
    WHERE id = p_order_id;
  ELSE
    UPDATE public.orders
    SET paid_amount = v_new_paid_amount
    WHERE id = p_order_id;
  END IF;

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

-- 3. Server-side auto-complete function for processing orders whose duration has elapsed.
--    Uses FOR UPDATE SKIP LOCKED to prevent race conditions with concurrent schedulers or cancellations.
CREATE OR REPLACE FUNCTION public.auto_complete_processing_orders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item RECORD;
  v_ing RECORD;
  v_needed NUMERIC(18, 4);
  v_current_qty NUMERIC(18, 4);
  v_avg_cost NUMERIC(18, 4);
  v_new_qty NUMERIC(18, 4);
  v_adv_acct UUID;
  v_rev_acct UUID;
  v_cogs_acct UUID;
  v_inv_acct UUID;
  v_journal_lines JSONB;
  v_completed_count INTEGER := 0;
BEGIN
  FOR v_order IN
    SELECT *
    FROM public.orders
    WHERE status = 'processing'
      AND processing_started_at IS NOT NULL
      AND (processing_started_at + (processing_duration_seconds * INTERVAL '1 second')) <= NOW()
    ORDER BY processing_started_at ASC
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Double-check status & stock_deducted inside lock
    IF v_order.status <> 'processing' THEN
      CONTINUE;
    END IF;

    IF NOT v_order.stock_deducted THEN
      FOR v_item IN SELECT * FROM public.order_items WHERE order_id = v_order.id
      LOOP
        IF v_item.recipe_id IS NOT NULL THEN
          FOR v_ing IN
            SELECT ri.ingredient_id, ri.base_quantity
            FROM public.recipe_items ri
            WHERE ri.recipe_id = v_item.recipe_id
          LOOP
            v_needed := v_ing.base_quantity * v_item.quantity;

            SELECT quantity_on_hand, average_cost INTO v_current_qty, v_avg_cost
            FROM public.inventory_balances
            WHERE business_id = v_order.business_id AND ingredient_id = v_ing.ingredient_id
            FOR UPDATE;

            v_current_qty := COALESCE(v_current_qty, 0);
            v_avg_cost := COALESCE(v_avg_cost, 0);
            v_new_qty := v_current_qty - v_needed;

            INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
            VALUES (v_order.business_id, v_ing.ingredient_id, v_new_qty, v_avg_cost, ROUND(v_new_qty * v_avg_cost, 2))
            ON CONFLICT (business_id, ingredient_id) DO UPDATE
            SET quantity_on_hand = v_new_qty,
                total_value = ROUND(v_new_qty * inventory_balances.average_cost, 2);

            INSERT INTO public.inventory_movements (
              business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
              balance_after, reference_type, reference_id, is_override, override_reason, created_by
            )
            VALUES (
              v_order.business_id, v_ing.ingredient_id, 'order_deduction', -v_needed, v_avg_cost, ROUND(v_needed * v_avg_cost, 2),
              v_new_qty, 'order', v_order.id, (v_new_qty < 0),
              CASE WHEN v_new_qty < 0 THEN 'Auto-complete after processing duration' ELSE NULL END,
              NULL
            );
          END LOOP;
        END IF;
      END LOOP;
    END IF;

    UPDATE public.orders
    SET status = 'completed',
        stock_deducted = TRUE,
        completed_by = NULL,
        completed_at = NOW()
    WHERE id = v_order.id
      AND status = 'processing';

    -- Accounting: Recognize Revenue + COGS
    v_journal_lines := '[]'::JSONB;
    v_adv_acct := public.get_system_account_id(v_order.business_id, 'CUSTOMER_ADVANCE');
    v_rev_acct := public.get_system_account_id(v_order.business_id, 'REVENUE');
    v_cogs_acct := public.get_system_account_id(v_order.business_id, 'COGS');
    v_inv_acct := public.get_system_account_id(v_order.business_id, 'INVENTORY');

    IF v_adv_acct IS NOT NULL AND v_rev_acct IS NOT NULL AND v_order.total_amount > 0 THEN
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_adv_acct, 'debit', v_order.total_amount, 'credit', 0, 'description', 'Rekonsiliasi uang muka'),
        jsonb_build_object('account_id', v_rev_acct, 'debit', 0, 'credit', v_order.total_amount, 'description', 'Pendapatan penjualan')
      );
    END IF;

    IF v_cogs_acct IS NOT NULL AND v_inv_acct IS NOT NULL AND v_order.total_cogs > 0 THEN
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_cogs_acct, 'debit', v_order.total_cogs, 'credit', 0, 'description', 'HPP penjualan'),
        jsonb_build_object('account_id', v_inv_acct, 'debit', 0, 'credit', v_order.total_cogs, 'description', 'Pengurangan persediaan')
      );
    END IF;

    IF jsonb_array_length(v_journal_lines) > 0 THEN
      PERFORM public.create_and_post_system_journal(
        v_order.business_id,
        CURRENT_DATE,
        'Pengakuan pendapatan & HPP ' || v_order.order_number,
        'order',
        v_order.id,
        v_journal_lines
      );
    END IF;

    PERFORM public.write_audit_log(
      v_order.business_id,
      'order.auto_complete',
      'order',
      v_order.id,
      NULL,
      jsonb_build_object('processing_started_at', v_order.processing_started_at, 'duration_seconds', v_order.processing_duration_seconds)
    );

    v_completed_count := v_completed_count + 1;
  END LOOP;

  RETURN v_completed_count;
END;
$$;

-- 4. Schedule pg_cron job if pg_cron is available in this Postgres instance
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
      PERFORM cron.unschedule('auto-complete-processing-orders')
      WHERE EXISTS (
        SELECT 1 FROM cron.job WHERE jobname = 'auto-complete-processing-orders'
      );
      PERFORM cron.schedule(
        'auto-complete-processing-orders',
        '* * * * *',
        'SELECT public.auto_complete_processing_orders();'
      );
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- pg_cron may not be enabled in all environments; Edge Function fallback is also provided.
  RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END;
$$;
