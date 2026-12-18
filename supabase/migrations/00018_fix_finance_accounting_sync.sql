-- 00018_fix_finance_accounting_sync.sql
-- 1. Seed default Chart of Accounts & Financial Categories for all businesses
-- 2. Add source traceability (source_type, source_id) to financial_transactions
-- 3. Sync process_payment_atomic, receive_purchase_atomic, and add pay_supplier_purchase_atomic

-- ============================================================
-- 1. Seed Default Chart of Accounts & Financial Categories
-- ============================================================
CREATE OR REPLACE FUNCTION public.seed_default_accounts(p_business_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rev_acct UUID;
  v_inv_acct UUID;
  v_ap_acct UUID;
  v_opex_acct UUID;
BEGIN
  INSERT INTO public.accounts (business_id, code, name, account_type, normal_balance, system_code)
  VALUES
    (p_business_id, '1001', 'Kas', 'asset', 'debit', 'CASH'),
    (p_business_id, '1002', 'Bank', 'asset', 'debit', 'BANK'),
    (p_business_id, '1003', 'QRIS Clearing', 'asset', 'debit', 'QRIS_CLEARING'),
    (p_business_id, '1101', 'Piutang Usaha', 'asset', 'debit', 'AR'),
    (p_business_id, '1201', 'Persediaan Bahan Baku', 'asset', 'debit', 'INVENTORY'),
    (p_business_id, '2001', 'Utang Usaha', 'liability', 'credit', 'AP'),
    (p_business_id, '2101', 'Uang Muka Pelanggan', 'liability', 'credit', 'CUSTOMER_ADVANCE'),
    (p_business_id, '3001', 'Modal Pemilik', 'equity', 'credit', 'OWNER_EQUITY'),
    (p_business_id, '4001', 'Pendapatan Penjualan', 'revenue', 'credit', 'REVENUE'),
    (p_business_id, '5001', 'Harga Pokok Penjualan', 'expense', 'debit', 'COGS'),
    (p_business_id, '6001', 'Beban Operasional', 'expense', 'debit', 'OPEX')
  ON CONFLICT (business_id, code) DO NOTHING;

  v_rev_acct := public.get_system_account_id(p_business_id, 'REVENUE');
  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');
  v_ap_acct := public.get_system_account_id(p_business_id, 'AP');
  v_opex_acct := public.get_system_account_id(p_business_id, 'OPEX');

  IF v_rev_acct IS NOT NULL THEN
    INSERT INTO public.financial_categories (business_id, name, tx_type, account_id)
    VALUES (p_business_id, 'Penjualan', 'income', v_rev_acct)
    ON CONFLICT (business_id, name, tx_type) DO NOTHING;
  END IF;

  IF v_inv_acct IS NOT NULL THEN
    INSERT INTO public.financial_categories (business_id, name, tx_type, account_id)
    VALUES (p_business_id, 'Pembelian Bahan', 'expense', v_inv_acct)
    ON CONFLICT (business_id, name, tx_type) DO NOTHING;
  END IF;

  IF v_ap_acct IS NOT NULL THEN
    INSERT INTO public.financial_categories (business_id, name, tx_type, account_id)
    VALUES (p_business_id, 'Pelunasan Utang', 'expense', v_ap_acct)
    ON CONFLICT (business_id, name, tx_type) DO NOTHING;
  END IF;

  IF v_opex_acct IS NOT NULL THEN
    INSERT INTO public.financial_categories (business_id, name, tx_type, account_id)
    VALUES (p_business_id, 'Pengeluaran Mendadak', 'expense', v_opex_acct)
    ON CONFLICT (business_id, name, tx_type) DO NOTHING;
  END IF;
END;
$$;

-- Seed for all existing businesses
DO $$
DECLARE
  v_biz RECORD;
BEGIN
  FOR v_biz IN SELECT id FROM public.businesses LOOP
    PERFORM public.seed_default_accounts(v_biz.id);
  END LOOP;
END;
$$;

-- Auto-seed for any new business created in the future
CREATE OR REPLACE FUNCTION public.trg_businesses_seed_accounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_default_accounts(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_businesses_seed_accounts ON public.businesses;
CREATE TRIGGER trg_businesses_seed_accounts
  AFTER INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.trg_businesses_seed_accounts();

-- ============================================================
-- 2. Add source traceability to financial_transactions
-- ============================================================
ALTER TABLE public.financial_transactions
  ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_transactions_source_unique
  ON public.financial_transactions(business_id, source_type, source_id)
  WHERE source_id IS NOT NULL;

-- ============================================================
-- 3. Update process_payment_atomic to also record financial_transactions
-- ============================================================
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

  -- If cash, require active shift for current user
  IF p_payment_method = 'cash' THEN
    SELECT id INTO v_session_id
    FROM public.cash_sessions
    WHERE business_id = p_business_id AND pic_user_id = auth.uid() AND status = 'open'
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

-- ============================================================
-- 4. Update receive_purchase_atomic to record financial_transactions for cash purchases
-- ============================================================
CREATE OR REPLACE FUNCTION public.receive_purchase_atomic(
  p_business_id UUID,
  p_supplier_id UUID,
  p_payment_type public.purchase_payment_type,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id UUID;
  v_purchase_id UUID;
  v_purchase_number TEXT;
  v_item JSONB;
  v_qty NUMERIC(18, 4);
  v_base_qty NUMERIC(18, 4);
  v_unit_cost NUMERIC(18, 4);
  v_line_cost NUMERIC(18, 2);
  v_total_amount NUMERIC(18, 2) := 0;
  v_cur_qty NUMERIC(18, 4);
  v_cur_avg NUMERIC(18, 4);
  v_new_qty NUMERIC(18, 4);
  v_new_avg NUMERIC(18, 4);
  v_inv_acct UUID;
  v_credit_acct UUID;
  v_journal_id UUID;
  v_cat_id UUID;
  v_tx_number TEXT;
BEGIN
  IF NOT public.has_permission(p_business_id, 'purchasing.create') THEN
    RAISE EXCEPTION 'Permission denied: purchasing.create';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.purchases
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN RETURN v_existing_id; END IF;
  END IF;

  v_purchase_number := 'PO-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);

  INSERT INTO public.purchases (
    business_id, supplier_id, purchase_number, payment_type, status, notes, idempotency_key, received_by
  )
  VALUES (
    p_business_id, p_supplier_id, v_purchase_number, p_payment_type,
    CASE WHEN p_payment_type = 'cash' THEN 'paid' ELSE 'received' END,
    p_notes, p_idempotency_key, auth.uid()
  )
  RETURNING id INTO v_purchase_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::NUMERIC(18, 4);
    v_base_qty := (v_item->>'base_quantity')::NUMERIC(18, 4);
    v_unit_cost := (v_item->>'unit_cost')::NUMERIC(18, 4);
    v_line_cost := ROUND(v_base_qty * v_unit_cost, 2);

    INSERT INTO public.purchase_items (
      business_id, purchase_id, ingredient_id, unit_id, quantity, base_quantity, unit_cost, total_cost
    )
    VALUES (
      p_business_id, v_purchase_id, (v_item->>'ingredient_id')::UUID, (v_item->>'unit_id')::UUID,
      v_qty, v_base_qty, v_unit_cost, v_line_cost
    );

    SELECT quantity_on_hand, average_cost INTO v_cur_qty, v_cur_avg
    FROM public.inventory_balances
    WHERE business_id = p_business_id AND ingredient_id = (v_item->>'ingredient_id')::UUID
    FOR UPDATE;

    v_cur_qty := COALESCE(v_cur_qty, 0);
    v_cur_avg := COALESCE(v_cur_avg, 0);
    v_new_qty := v_cur_qty + v_base_qty;

    IF v_new_qty > 0 THEN
      v_new_avg := ROUND(((GREATEST(v_cur_qty, 0) * v_cur_avg) + v_line_cost) / v_new_qty, 4);
    ELSE
      v_new_avg := v_unit_cost;
    END IF;

    INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
    VALUES (p_business_id, (v_item->>'ingredient_id')::UUID, v_new_qty, v_new_avg, ROUND(v_new_qty * v_new_avg, 2))
    ON CONFLICT (business_id, ingredient_id) DO UPDATE
    SET quantity_on_hand = v_new_qty,
        average_cost = v_new_avg,
        total_value = ROUND(v_new_qty * v_new_avg, 2);

    INSERT INTO public.inventory_movements (
      business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
      balance_after, reference_type, reference_id, created_by
    )
    VALUES (
      p_business_id, (v_item->>'ingredient_id')::UUID, 'purchase_receive', v_base_qty, v_unit_cost, v_line_cost,
      v_new_qty, 'purchase', v_purchase_id, auth.uid()
    );

    v_total_amount := v_total_amount + v_line_cost;
  END LOOP;

  UPDATE public.purchases
  SET total_amount = v_total_amount,
      paid_amount = CASE WHEN p_payment_type = 'cash' THEN v_total_amount ELSE 0 END
  WHERE id = v_purchase_id;

  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');
  v_credit_acct := CASE WHEN p_payment_type = 'cash'
    THEN public.get_system_account_id(p_business_id, 'CASH')
    ELSE public.get_system_account_id(p_business_id, 'AP')
  END;

  IF v_inv_acct IS NOT NULL AND v_credit_acct IS NOT NULL AND v_total_amount > 0 THEN
    v_journal_id := public.create_and_post_system_journal(
      p_business_id,
      CURRENT_DATE,
      'Pembelian bahan baku ' || v_purchase_number,
      'purchase',
      v_purchase_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_inv_acct, 'debit', v_total_amount, 'credit', 0, 'description', 'Persediaan masuk'),
        jsonb_build_object('account_id', v_credit_acct, 'debit', 0, 'credit', v_total_amount, 'description', CASE WHEN p_payment_type = 'cash' THEN 'Kas keluar' ELSE 'Utang usaha' END)
      )
    );
  END IF;

  IF p_payment_type = 'cash' AND v_total_amount > 0 THEN
    SELECT id INTO v_cat_id
    FROM public.financial_categories
    WHERE business_id = p_business_id AND tx_type = 'expense' AND name = 'Pembelian Bahan'
    LIMIT 1;

    IF v_cat_id IS NOT NULL THEN
      v_tx_number := 'PUR-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);
      INSERT INTO public.financial_transactions (
        business_id, tx_number, tx_type, category_id, payment_method, amount, tx_date,
        description, source_type, source_id, journal_entry_id, created_by
      )
      VALUES (
        p_business_id, v_tx_number, 'expense', v_cat_id, 'cash', v_total_amount, CURRENT_DATE,
        'Pembelian tunai ' || v_purchase_number, 'purchase', v_purchase_id, v_journal_id, auth.uid()
      )
      ON CONFLICT (business_id, source_type, source_id) WHERE source_id IS NOT NULL DO NOTHING;
    END IF;
  END IF;

  PERFORM public.write_audit_log(p_business_id, 'purchase.receive', 'purchase', v_purchase_id, NULL, jsonb_build_object('total_amount', v_total_amount));
  RETURN v_purchase_id;
END;
$$;
