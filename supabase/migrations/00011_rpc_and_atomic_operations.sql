-- 00011_rpc_and_atomic_operations.sql
-- Atomic Business Operations (Orders, Payments, Refunds, Inventory, Purchasing, Shifts, Accounting, Permissions)

-- Helper: Get system account ID by system_code
CREATE OR REPLACE FUNCTION public.get_system_account_id(p_business_id UUID, p_system_code TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.accounts
  WHERE business_id = p_business_id AND system_code = p_system_code AND is_active = TRUE
  LIMIT 1;
$$;

-- Helper: Create and immediately post a balanced system journal entry
CREATE OR REPLACE FUNCTION public.create_and_post_system_journal(
  p_business_id UUID,
  p_entry_date DATE,
  p_description TEXT,
  p_reference_type TEXT,
  p_reference_id UUID,
  p_lines JSONB -- Array of {account_id, debit, credit, description}
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_journal_id UUID;
  v_journal_number TEXT;
  v_total_debit NUMERIC(18, 2) := 0;
  v_total_credit NUMERIC(18, 2) := 0;
  v_line JSONB;
  v_period_id UUID;
BEGIN
  -- Check if date falls in a closed period
  SELECT id INTO v_period_id
  FROM public.accounting_periods
  WHERE business_id = p_business_id
    AND p_entry_date BETWEEN start_date AND end_date
  LIMIT 1;

  IF v_period_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.accounting_periods WHERE id = v_period_id AND status = 'closed') THEN
      RAISE EXCEPTION 'Accounting period for date % is closed.', p_entry_date;
    END IF;
  END IF;

  v_journal_number := 'JRN-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 6);

  INSERT INTO public.journal_entries (
    business_id, journal_number, entry_date, period_id, description,
    reference_type, reference_id, status, created_by
  )
  VALUES (
    p_business_id, v_journal_number, p_entry_date, v_period_id, p_description,
    p_reference_type, p_reference_id, 'draft', auth.uid()
  )
  RETURNING id INTO v_journal_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    INSERT INTO public.journal_lines (
      business_id, journal_entry_id, account_id, description, debit, credit
    )
    VALUES (
      p_business_id,
      v_journal_id,
      (v_line->>'account_id')::UUID,
      v_line->>'description',
      COALESCE((v_line->>'debit')::NUMERIC(18, 2), 0),
      COALESCE((v_line->>'credit')::NUMERIC(18, 2), 0)
    );
    v_total_debit := v_total_debit + COALESCE((v_line->>'debit')::NUMERIC(18, 2), 0);
    v_total_credit := v_total_credit + COALESCE((v_line->>'credit')::NUMERIC(18, 2), 0);
  END LOOP;

  IF v_total_debit <> v_total_credit OR v_total_debit <= 0 THEN
    RAISE EXCEPTION 'Journal entry is unbalanced: debit=%, credit=%', v_total_debit, v_total_credit;
  END IF;

  UPDATE public.journal_entries
  SET status = 'posted',
      total_debit = v_total_debit,
      total_credit = v_total_credit,
      posted_by = auth.uid(),
      posted_at = NOW()
  WHERE id = v_journal_id;

  RETURN v_journal_id;
END;
$$;

-- 1. Open Shift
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
BEGIN
  IF NOT public.has_permission(p_business_id, 'shifts.open') THEN
    RAISE EXCEPTION 'Permission denied: shifts.open';
  END IF;

  IF p_opening_cash < 0 THEN
    RAISE EXCEPTION 'Opening cash cannot be negative.';
  END IF;

  INSERT INTO public.cash_sessions (
    business_id, pic_user_id, status, opening_cash, expected_cash, notes
  )
  VALUES (
    p_business_id, auth.uid(), 'open', p_opening_cash, p_opening_cash, p_notes
  )
  RETURNING id INTO v_session_id;

  PERFORM public.write_audit_log(p_business_id, 'shift.open', 'cash_session', v_session_id, NULL, jsonb_build_object('opening_cash', p_opening_cash));
  RETURN v_session_id;
END;
$$;

-- 2. Close Shift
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

  IF v_session.pic_user_id <> auth.uid() AND NOT public.has_permission(p_business_id, 'shifts.reconcile') THEN
    RAISE EXCEPTION 'You can only close your own shift.';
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

  PERFORM public.write_audit_log(p_business_id, 'shift.close', 'cash_session', p_session_id, NULL,
    jsonb_build_object('expected_cash', v_expected, 'physical_cash_count', p_physical_cash_count, 'discrepancy', v_discrepancy));

  RETURN jsonb_build_object('expected_cash', v_expected, 'physical_cash_count', p_physical_cash_count, 'discrepancy', v_discrepancy);
END;
$$;

-- 3. Create Order
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_business_id UUID,
  p_customer_id UUID DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB, -- [{product_id, quantity}]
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
  v_order_id UUID;
  v_order_number TEXT;
  v_item JSONB;
  v_product public.products%ROWTYPE;
  v_recipe_id UUID;
  v_recipe_snapshot JSONB;
  v_unit_cogs NUMERIC(18, 4);
  v_qty NUMERIC(18, 4);
  v_line_total NUMERIC(18, 2);
  v_line_cogs NUMERIC(18, 2);
  v_subtotal NUMERIC(18, 2) := 0;
  v_total_cogs NUMERIC(18, 2) := 0;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.create') THEN
    RAISE EXCEPTION 'Permission denied: orders.create';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.orders
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item.';
  END IF;

  v_order_number := 'ORD-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);

  INSERT INTO public.orders (
    business_id, order_number, customer_id, status, notes, idempotency_key, created_by
  )
  VALUES (
    p_business_id, v_order_number, p_customer_id, 'pending', p_notes, p_idempotency_key, auth.uid()
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::NUMERIC(18, 4);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be positive.';
    END IF;

    SELECT * INTO v_product FROM public.products
    WHERE id = (v_item->>'product_id')::UUID AND business_id = p_business_id AND is_active = TRUE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Active product not found.';
    END IF;

    -- Get active recipe and compute COGS snapshot
    SELECT r.id INTO v_recipe_id
    FROM public.recipes r
    WHERE r.business_id = p_business_id AND r.product_id = v_product.id AND r.is_active = TRUE
    LIMIT 1;

    v_unit_cogs := 0;
    v_recipe_snapshot := NULL;

    IF v_recipe_id IS NOT NULL THEN
      SELECT
        COALESCE(SUM(ri.base_quantity * COALESCE(ib.average_cost, 0)), 0),
        jsonb_agg(jsonb_build_object(
          'ingredient_id', ri.ingredient_id,
          'base_quantity', ri.base_quantity,
          'average_cost', COALESCE(ib.average_cost, 0)
        ))
      INTO v_unit_cogs, v_recipe_snapshot
      FROM public.recipe_items ri
      LEFT JOIN public.inventory_balances ib ON ib.ingredient_id = ri.ingredient_id AND ib.business_id = ri.business_id
      WHERE ri.recipe_id = v_recipe_id;
    END IF;

    v_line_total := ROUND(v_product.selling_price * v_qty, 2);
    v_line_cogs := ROUND(v_unit_cogs * v_qty, 2);

    INSERT INTO public.order_items (
      business_id, order_id, product_id, recipe_id, product_name_snapshot,
      unit_price_snapshot, quantity, line_total, unit_cogs_snapshot, line_cogs_snapshot, recipe_snapshot
    )
    VALUES (
      p_business_id, v_order_id, v_product.id, v_recipe_id, v_product.name,
      v_product.selling_price, v_qty, v_line_total, v_unit_cogs, v_line_cogs, v_recipe_snapshot
    );

    v_subtotal := v_subtotal + v_line_total;
    v_total_cogs := v_total_cogs + v_line_cogs;
  END LOOP;

  UPDATE public.orders
  SET subtotal = v_subtotal,
      total_amount = v_subtotal,
      total_cogs = v_total_cogs
  WHERE id = v_order_id;

  PERFORM public.write_audit_log(p_business_id, 'order.create', 'order', v_order_id, NULL, jsonb_build_object('order_number', v_order_number, 'total_amount', v_subtotal));
  RETURN v_order_id;
END;
$$;

-- 4. Process Payment (Prepayment / Customer Advance; QRIS -> QRIS Clearing; Cash -> Cash Session)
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
    PERFORM public.create_and_post_system_journal(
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

  PERFORM public.write_audit_log(p_business_id, 'payment.process', 'payment', v_payment_id, NULL, jsonb_build_object('order_id', p_order_id, 'amount', p_amount, 'method', p_payment_method));
  RETURN v_payment_id;
END;
$$;

-- 5. Complete Order (Deducts Stock, Recognizes Revenue & COGS, Reconciles Customer Advance)
CREATE OR REPLACE FUNCTION public.complete_order_atomic(
  p_business_id UUID,
  p_order_id UUID,
  p_override_stock BOOLEAN DEFAULT FALSE,
  p_override_reason TEXT DEFAULT NULL
)
RETURNS VOID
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
  v_journal_lines JSONB := '[]'::JSONB;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.update') THEN
    RAISE EXCEPTION 'Permission denied: orders.update';
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = 'completed' THEN
    RAISE EXCEPTION 'Order is already completed.';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled order cannot be completed.';
  END IF;

  IF v_order.stock_deducted THEN
    RAISE EXCEPTION 'Stock already deducted for this order.';
  END IF;

  IF p_override_stock THEN
    IF NOT public.has_permission(p_business_id, 'inventory.override_stock') THEN
      RAISE EXCEPTION 'Permission denied: inventory.override_stock';
    END IF;
    IF p_override_reason IS NULL OR length(trim(p_override_reason)) < 3 THEN
      RAISE EXCEPTION 'Override reason is required.';
    END IF;
  END IF;

  -- Deduct stock for each order item's recipe
  FOR v_item IN SELECT * FROM public.order_items WHERE order_id = p_order_id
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
        WHERE business_id = p_business_id AND ingredient_id = v_ing.ingredient_id
        FOR UPDATE;

        v_current_qty := COALESCE(v_current_qty, 0);
        v_avg_cost := COALESCE(v_avg_cost, 0);
        v_new_qty := v_current_qty - v_needed;

        IF v_new_qty < 0 AND NOT p_override_stock THEN
          RAISE EXCEPTION 'Insufficient stock for ingredient %. Available: %, Needed: %', v_ing.ingredient_id, v_current_qty, v_needed;
        END IF;

        INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
        VALUES (p_business_id, v_ing.ingredient_id, v_new_qty, v_avg_cost, ROUND(v_new_qty * v_avg_cost, 2))
        ON CONFLICT (business_id, ingredient_id) DO UPDATE
        SET quantity_on_hand = v_new_qty,
            total_value = ROUND(v_new_qty * inventory_balances.average_cost, 2);

        INSERT INTO public.inventory_movements (
          business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
          balance_after, reference_type, reference_id, is_override, override_reason, created_by
        )
        VALUES (
          p_business_id, v_ing.ingredient_id, 'order_deduction', -v_needed, v_avg_cost, ROUND(v_needed * v_avg_cost, 2),
          v_new_qty, 'order', p_order_id, p_override_stock, p_override_reason, auth.uid()
        );
      END LOOP;
    END IF;
  END LOOP;

  UPDATE public.orders
  SET status = 'completed',
      stock_deducted = TRUE,
      stock_override_used = p_override_stock,
      stock_override_reason = p_override_reason,
      stock_override_by = CASE WHEN p_override_stock THEN auth.uid() ELSE NULL END,
      completed_by = auth.uid(),
      completed_at = NOW()
  WHERE id = p_order_id;

  -- Accounting: Recognize Revenue (Debit Customer Advances, Credit Revenue) + COGS (Debit COGS, Credit Inventory)
  v_adv_acct := public.get_system_account_id(p_business_id, 'CUSTOMER_ADVANCE');
  v_rev_acct := public.get_system_account_id(p_business_id, 'REVENUE');
  v_cogs_acct := public.get_system_account_id(p_business_id, 'COGS');
  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');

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
      p_business_id,
      CURRENT_DATE,
      'Pengakuan pendapatan & HPP ' || v_order.order_number,
      'order',
      p_order_id,
      v_journal_lines
    );
  END IF;

  PERFORM public.write_audit_log(p_business_id, 'order.complete', 'order', p_order_id, NULL,
    jsonb_build_object('override_used', p_override_stock, 'override_reason', p_override_reason));
END;
$$;

-- 6. Cancel Order
CREATE OR REPLACE FUNCTION public.cancel_order_atomic(
  p_business_id UUID,
  p_order_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.cancel') THEN
    RAISE EXCEPTION 'Permission denied: orders.cancel';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  IF v_order.status = 'completed' THEN RAISE EXCEPTION 'Completed order cannot be cancelled; use refund.'; END IF;
  IF v_order.status = 'cancelled' THEN RAISE EXCEPTION 'Order is already cancelled.'; END IF;

  UPDATE public.orders
  SET status = 'cancelled',
      cancelled_by = auth.uid(),
      cancelled_at = NOW(),
      cancel_reason = p_reason
  WHERE id = p_order_id;

  PERFORM public.write_audit_log(p_business_id, 'order.cancel', 'order', p_order_id, NULL, jsonb_build_object('reason', p_reason));
END;
$$;

-- 7. Receive Purchase (Moving Weighted Average + AP/Cash)
CREATE OR REPLACE FUNCTION public.receive_purchase_atomic(
  p_business_id UUID,
  p_supplier_id UUID,
  p_payment_type public.purchase_payment_type,
  p_items JSONB, -- [{ingredient_id, unit_id, quantity, base_quantity, unit_cost}]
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

    -- Moving Weighted Average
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

  -- Accounting: Debit Inventory, Credit Cash (if cash) or AP (if credit)
  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');
  v_credit_acct := CASE WHEN p_payment_type = 'cash'
    THEN public.get_system_account_id(p_business_id, 'CASH')
    ELSE public.get_system_account_id(p_business_id, 'AP')
  END;

  IF v_inv_acct IS NOT NULL AND v_credit_acct IS NOT NULL AND v_total_amount > 0 THEN
    PERFORM public.create_and_post_system_journal(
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

  PERFORM public.write_audit_log(p_business_id, 'purchase.receive', 'purchase', v_purchase_id, NULL, jsonb_build_object('total_amount', v_total_amount));
  RETURN v_purchase_id;
END;
$$;

-- 8. Record Financial Transaction (Income / Expense)
CREATE OR REPLACE FUNCTION public.record_financial_transaction_atomic(
  p_business_id UUID,
  p_tx_type public.financial_tx_type,
  p_category_id UUID,
  p_payment_method public.payment_method,
  p_amount NUMERIC(18, 2),
  p_tx_date DATE,
  p_description TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id UUID;
  v_tx_id UUID;
  v_tx_number TEXT;
  v_cat_acct UUID;
  v_pay_acct UUID;
  v_journal_id UUID;
BEGIN
  IF NOT public.has_permission(p_business_id, 'finance.create') THEN
    RAISE EXCEPTION 'Permission denied: finance.create';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.financial_transactions
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN RETURN v_existing_id; END IF;
  END IF;

  SELECT account_id INTO v_cat_acct FROM public.financial_categories
  WHERE id = p_category_id AND business_id = p_business_id AND tx_type = p_tx_type;
  IF v_cat_acct IS NULL THEN
    RAISE EXCEPTION 'Financial category not found.';
  END IF;

  v_pay_acct := CASE p_payment_method
    WHEN 'cash' THEN public.get_system_account_id(p_business_id, 'CASH')
    WHEN 'qris' THEN public.get_system_account_id(p_business_id, 'QRIS_CLEARING')
    WHEN 'bank_transfer' THEN public.get_system_account_id(p_business_id, 'BANK')
  END;

  v_tx_number := 'FIN-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);

  IF v_pay_acct IS NOT NULL THEN
    IF p_tx_type = 'expense' THEN
      v_journal_id := public.create_and_post_system_journal(
        p_business_id, p_tx_date, p_description, 'financial_tx', NULL,
        jsonb_build_array(
          jsonb_build_object('account_id', v_cat_acct, 'debit', p_amount, 'credit', 0, 'description', p_description),
          jsonb_build_object('account_id', v_pay_acct, 'debit', 0, 'credit', p_amount, 'description', 'Pembayaran beban')
        )
      );
    ELSE
      v_journal_id := public.create_and_post_system_journal(
        p_business_id, p_tx_date, p_description, 'financial_tx', NULL,
        jsonb_build_array(
          jsonb_build_object('account_id', v_pay_acct, 'debit', p_amount, 'credit', 0, 'description', 'Penerimaan kas/bank'),
          jsonb_build_object('account_id', v_cat_acct, 'debit', 0, 'credit', p_amount, 'description', p_description)
        )
      );
    END IF;
  END IF;

  INSERT INTO public.financial_transactions (
    business_id, tx_number, tx_type, category_id, payment_method, amount, tx_date, description, journal_entry_id, idempotency_key, created_by
  )
  VALUES (
    p_business_id, v_tx_number, p_tx_type, p_category_id, p_payment_method, p_amount, p_tx_date, p_description, v_journal_id, p_idempotency_key, auth.uid()
  )
  RETURNING id INTO v_tx_id;

  PERFORM public.write_audit_log(p_business_id, 'finance.create', 'financial_transaction', v_tx_id, NULL, jsonb_build_object('amount', p_amount, 'tx_type', p_tx_type));
  RETURN v_tx_id;
END;
$$;

-- 9. Update Staff Permission Override
CREATE OR REPLACE FUNCTION public.update_staff_permission_atomic(
  p_business_id UUID,
  p_target_user_id UUID,
  p_permission_key TEXT,
  p_effect public.permission_effect,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_role public.app_role;
  v_actor_role public.app_role;
BEGIN
  IF NOT public.has_permission(p_business_id, 'permissions.manage') THEN
    RAISE EXCEPTION 'Permission denied: permissions.manage';
  END IF;

  v_actor_role := public.get_user_role(p_business_id);
  SELECT role INTO v_target_role FROM public.business_members
  WHERE business_id = p_business_id AND user_id = p_target_user_id;

  IF v_target_role = 'owner' AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Admin cannot modify Owner permissions.';
  END IF;

  INSERT INTO public.user_permission_overrides (business_id, user_id, permission_key, effect, reason, granted_by)
  VALUES (p_business_id, p_target_user_id, p_permission_key, p_effect, p_reason, auth.uid())
  ON CONFLICT (business_id, user_id, permission_key) DO UPDATE
  SET effect = p_effect, reason = p_reason, granted_by = auth.uid();

  PERFORM public.write_audit_log(p_business_id, 'permission.override', 'user_permission_override', p_target_user_id, NULL,
    jsonb_build_object('permission_key', p_permission_key, 'effect', p_effect, 'reason', p_reason));
END;
$$;
