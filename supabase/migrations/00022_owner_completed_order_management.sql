-- 00022_owner_completed_order_management.sql
-- Owner-only Completed Order Edit & Void/Cancel with atomic inventory, COGS, accounting journal, and internal correction history.

-- 1. Internal Correction History Table
CREATE TABLE IF NOT EXISTS public.order_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  correction_type TEXT NOT NULL CHECK (correction_type IN ('edit_completed', 'void_completed')),
  corrected_by UUID NOT NULL REFERENCES public.profiles(id),
  corrected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL,
  before_data JSONB NOT NULL,
  after_data JSONB NOT NULL,
  financial_impact JSONB NOT NULL DEFAULT '{}'::JSONB,
  stock_impact JSONB NOT NULL DEFAULT '[]'::JSONB,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied')),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_order_corrections_business_order
  ON public.order_corrections(business_id, order_id, corrected_at DESC);

ALTER TABLE public.order_corrections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_corrections_select_owner ON public.order_corrections;
CREATE POLICY order_corrections_select_owner ON public.order_corrections
  FOR SELECT
  USING (
    public.get_user_role(business_id) = 'owner'
    OR public.has_permission(business_id, 'orders.view_corrections')
  );

-- 2. Owner-Only Edit Completed Order Atomic
CREATE OR REPLACE FUNCTION public.owner_edit_completed_order_atomic(
  p_business_id UUID,
  p_order_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_delivery_address TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Koreksi pesanan selesai oleh Owner'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_order public.orders%ROWTYPE;
  v_old_items JSONB;
  v_old_promos JSONB;
  v_before_data JSONB;
  v_after_data JSONB;
  v_item JSONB;
  v_product RECORD;
  v_qty INTEGER;
  v_line_total NUMERIC(18, 2);
  v_line_cogs NUMERIC(18, 2);
  v_new_subtotal NUMERIC(18, 2) := 0;
  v_new_cogs NUMERIC(18, 2) := 0;
  v_discount_amount NUMERIC(18, 2) := 0;
  v_new_total NUMERIC(18, 2) := 0;
  v_rev_diff NUMERIC(18, 2) := 0;
  v_cogs_diff NUMERIC(18, 2) := 0;
  v_ing RECORD;
  v_current_qty NUMERIC(18, 4);
  v_avg_cost NUMERIC(18, 4);
  v_new_qty NUMERIC(18, 4);
  v_delta NUMERIC(18, 4);
  v_stock_impact JSONB := '[]'::JSONB;
  v_adv_acct UUID;
  v_rev_acct UUID;
  v_cogs_acct UUID;
  v_inv_acct UUID;
  v_journal_lines JSONB := '[]'::JSONB;
  v_journal_id UUID;
  v_correction_id UUID;
  v_reason TEXT;
BEGIN
  -- Strict backend Owner-only check
  v_role := public.get_user_role(p_business_id);
  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Permission denied: Hanya Owner yang dapat mengedit pesanan selesai.';
  END IF;

  v_reason := COALESCE(NULLIF(trim(p_reason), ''), 'Koreksi pesanan selesai oleh Owner');

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Pesanan harus memiliki minimal 1 item produk.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan tidak ditemukan.';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Hanya pesanan berstatus Completed yang dapat diedit melalui fitur ini.';
  END IF;

  -- Snapshot before_data
  SELECT COALESCE(jsonb_agg(to_jsonb(oi.*)), '[]'::JSONB)
  INTO v_old_items
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id AND oi.business_id = p_business_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(op.*)), '[]'::JSONB)
  INTO v_old_promos
  FROM public.order_promos op
  WHERE op.order_id = p_order_id AND op.business_id = p_business_id;

  v_before_data := jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', v_old_items,
    'promos', v_old_promos
  );

  -- Create temp table for old vs new ingredient usage
  CREATE TEMP TABLE IF NOT EXISTS _tmp_ing_usage (
    ingredient_id UUID PRIMARY KEY,
    old_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
    new_qty NUMERIC(18, 4) NOT NULL DEFAULT 0
  ) ON COMMIT DROP;
  TRUNCATE TABLE _tmp_ing_usage;

  INSERT INTO _tmp_ing_usage (ingredient_id, old_qty, new_qty)
  SELECT ri.ingredient_id, SUM(ri.base_quantity * oi.quantity), 0
  FROM public.order_items oi
  JOIN public.recipe_items ri ON ri.recipe_id = oi.recipe_id
  WHERE oi.order_id = p_order_id AND oi.business_id = p_business_id AND oi.recipe_id IS NOT NULL
  GROUP BY ri.ingredient_id;

  -- Replace order_items
  DELETE FROM public.order_items
  WHERE order_id = p_order_id AND business_id = p_business_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::INTEGER, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas item harus lebih dari 0.';
    END IF;

    SELECT p.id, p.name, p.selling_price, p.recipe_id,
           COALESCE((
             SELECT SUM(ri.base_quantity * COALESCE(ib.average_cost, 0))
             FROM public.recipe_items ri
             LEFT JOIN public.inventory_balances ib
               ON ib.business_id = p_business_id AND ib.ingredient_id = ri.ingredient_id
             WHERE ri.recipe_id = p.recipe_id
           ), 0) AS unit_cogs
    INTO v_product
    FROM public.products p
    WHERE p.id = (v_item->>'product_id')::UUID
      AND p.business_id = p_business_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk tidak ditemukan: %', v_item->>'product_id';
    END IF;

    v_line_total := ROUND(v_product.selling_price * v_qty, 2);
    v_line_cogs := ROUND(v_product.unit_cogs * v_qty, 2);
    v_new_subtotal := v_new_subtotal + v_line_total;
    v_new_cogs := v_new_cogs + v_line_cogs;

    INSERT INTO public.order_items (
      business_id, order_id, product_id, recipe_id,
      product_name_snapshot, quantity, unit_price, unit_cogs_snapshot,
      line_total, line_cogs
    ) VALUES (
      p_business_id, p_order_id, v_product.id, v_product.recipe_id,
      v_product.name, v_qty, v_product.selling_price, v_product.unit_cogs,
      v_line_total, v_line_cogs
    );

    IF v_product.recipe_id IS NOT NULL THEN
      INSERT INTO _tmp_ing_usage (ingredient_id, old_qty, new_qty)
      SELECT ri.ingredient_id, 0, ri.base_quantity * v_qty
      FROM public.recipe_items ri
      WHERE ri.recipe_id = v_product.recipe_id
      ON CONFLICT (ingredient_id) DO UPDATE
      SET new_qty = _tmp_ing_usage.new_qty + EXCLUDED.new_qty;
    END IF;
  END LOOP;

  -- Preserve existing promo discount ratio/cap if order had discount, capped at new subtotal
  v_discount_amount := LEAST(COALESCE(v_order.discount_amount, 0), v_new_subtotal);
  v_new_total := GREATEST(0, v_new_subtotal - v_discount_amount);

  -- Adjust inventory for ingredient deltas
  FOR v_ing IN SELECT * FROM _tmp_ing_usage WHERE old_qty <> new_qty
  LOOP
    v_delta := v_ing.old_qty - v_ing.new_qty; -- >0: return to stock, <0: deduct more

    SELECT quantity_on_hand, average_cost INTO v_current_qty, v_avg_cost
    FROM public.inventory_balances
    WHERE business_id = p_business_id AND ingredient_id = v_ing.ingredient_id
    FOR UPDATE;

    v_current_qty := COALESCE(v_current_qty, 0);
    v_avg_cost := COALESCE(v_avg_cost, 0);
    v_new_qty := v_current_qty + v_delta;

    INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
    VALUES (p_business_id, v_ing.ingredient_id, v_new_qty, v_avg_cost, ROUND(v_new_qty * v_avg_cost, 2))
    ON CONFLICT (business_id, ingredient_id) DO UPDATE
    SET quantity_on_hand = v_new_qty,
        total_value = ROUND(v_new_qty * inventory_balances.average_cost, 2);

    INSERT INTO public.inventory_movements (
      business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
      balance_after, reference_type, reference_id, is_override, override_reason, created_by
    ) VALUES (
      p_business_id,
      v_ing.ingredient_id,
      CASE WHEN v_delta > 0 THEN 'order_return'::public.inventory_movement_type ELSE 'order_deduction'::public.inventory_movement_type END,
      v_delta,
      v_avg_cost,
      ROUND(ABS(v_delta) * v_avg_cost, 2),
      v_new_qty,
      'order_correction',
      p_order_id,
      FALSE,
      v_reason,
      auth.uid()
    );

    v_stock_impact := v_stock_impact || jsonb_build_array(
      jsonb_build_object(
        'ingredient_id', v_ing.ingredient_id,
        'old_qty', v_ing.old_qty,
        'new_qty', v_ing.new_qty,
        'delta', v_delta
      )
    );
  END LOOP;

  -- Update order header (do NOT mutate paid_amount or payments)
  UPDATE public.orders
  SET subtotal = v_new_subtotal,
      discount_amount = v_discount_amount,
      total_amount = v_new_total,
      total_cogs = v_new_cogs,
      notes = COALESCE(p_notes, notes),
      customer_id = COALESCE(p_customer_id, customer_id),
      delivery_address = COALESCE(p_delivery_address, delivery_address),
      updated_at = NOW()
  WHERE id = p_order_id;

  -- Post balanced correction journal for Revenue & COGS differences
  v_rev_diff := v_new_total - v_order.total_amount;
  v_cogs_diff := v_new_cogs - v_order.total_cogs;

  v_adv_acct := public.get_system_account_id(p_business_id, 'CUSTOMER_ADVANCE');
  v_rev_acct := public.get_system_account_id(p_business_id, 'REVENUE');
  v_cogs_acct := public.get_system_account_id(p_business_id, 'COGS');
  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');

  IF v_adv_acct IS NOT NULL AND v_rev_acct IS NOT NULL AND v_rev_diff <> 0 THEN
    IF v_rev_diff > 0 THEN
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_adv_acct, 'debit', v_rev_diff, 'credit', 0, 'description', 'Koreksi uang muka (+) ' || v_order.order_number),
        jsonb_build_object('account_id', v_rev_acct, 'debit', 0, 'credit', v_rev_diff, 'description', 'Koreksi pendapatan (+) ' || v_order.order_number)
      );
    ELSE
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_rev_acct, 'debit', ABS(v_rev_diff), 'credit', 0, 'description', 'Koreksi pendapatan (-) ' || v_order.order_number),
        jsonb_build_object('account_id', v_adv_acct, 'debit', 0, 'credit', ABS(v_rev_diff), 'description', 'Koreksi uang muka (-) ' || v_order.order_number)
      );
    END IF;
  END IF;

  IF v_cogs_acct IS NOT NULL AND v_inv_acct IS NOT NULL AND v_cogs_diff <> 0 THEN
    IF v_cogs_diff > 0 THEN
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_cogs_acct, 'debit', v_cogs_diff, 'credit', 0, 'description', 'Koreksi HPP (+) ' || v_order.order_number),
        jsonb_build_object('account_id', v_inv_acct, 'debit', 0, 'credit', v_cogs_diff, 'description', 'Koreksi persediaan (-) ' || v_order.order_number)
      );
    ELSE
      v_journal_lines := v_journal_lines || jsonb_build_array(
        jsonb_build_object('account_id', v_inv_acct, 'debit', ABS(v_cogs_diff), 'credit', 0, 'description', 'Koreksi persediaan (+) ' || v_order.order_number),
        jsonb_build_object('account_id', v_cogs_acct, 'debit', 0, 'credit', ABS(v_cogs_diff), 'description', 'Koreksi HPP (-) ' || v_order.order_number)
      );
    END IF;
  END IF;

  IF jsonb_array_length(v_journal_lines) > 0 THEN
    v_journal_id := public.create_and_post_system_journal(
      p_business_id,
      CURRENT_DATE,
      'Koreksi pesanan selesai ' || v_order.order_number,
      'order_correction',
      p_order_id,
      v_journal_lines
    );
  END IF;

  SELECT jsonb_build_object(
    'order', to_jsonb(o.*),
    'items', COALESCE((SELECT jsonb_agg(to_jsonb(oi.*)) FROM public.order_items oi WHERE oi.order_id = p_order_id), '[]'::JSONB)
  ) INTO v_after_data
  FROM public.orders o WHERE o.id = p_order_id;

  INSERT INTO public.order_corrections (
    business_id, order_id, correction_type, corrected_by, reason,
    before_data, after_data, financial_impact, stock_impact, status
  ) VALUES (
    p_business_id, p_order_id, 'edit_completed', auth.uid(), v_reason,
    v_before_data, v_after_data,
    jsonb_build_object(
      'old_total', v_order.total_amount,
      'new_total', v_new_total,
      'revenue_delta', v_rev_diff,
      'cogs_delta', v_cogs_diff,
      'paid_amount', v_order.paid_amount,
      'payment_difference', v_new_total - v_order.paid_amount,
      'journal_entry_id', v_journal_id
    ),
    v_stock_impact,
    'applied'
  ) RETURNING id INTO v_correction_id;

  PERFORM public.write_audit_log(
    p_business_id, 'order.owner_edit_completed', 'order', p_order_id,
    jsonb_build_object('total_amount', v_order.total_amount, 'total_cogs', v_order.total_cogs),
    jsonb_build_object('total_amount', v_new_total, 'total_cogs', v_new_cogs, 'correction_id', v_correction_id)
  );

  RETURN jsonb_build_object(
    'correction_id', v_correction_id,
    'order_id', p_order_id,
    'old_total', v_order.total_amount,
    'new_total', v_new_total,
    'paid_amount', v_order.paid_amount,
    'payment_difference', v_new_total - v_order.paid_amount,
    'journal_entry_id', v_journal_id,
    'stock_impact', v_stock_impact
  );
END;
$$;

-- 3. Owner-Only Void/Cancel Completed Order Atomic
CREATE OR REPLACE FUNCTION public.owner_void_completed_order_atomic(
  p_business_id UUID,
  p_order_id UUID,
  p_reason TEXT,
  p_return_stock BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_order public.orders%ROWTYPE;
  v_before_data JSONB;
  v_after_data JSONB;
  v_ing RECORD;
  v_current_qty NUMERIC(18, 4);
  v_avg_cost NUMERIC(18, 4);
  v_new_qty NUMERIC(18, 4);
  v_returned_cogs NUMERIC(18, 2) := 0;
  v_stock_impact JSONB := '[]'::JSONB;
  v_adv_acct UUID;
  v_rev_acct UUID;
  v_cogs_acct UUID;
  v_inv_acct UUID;
  v_journal_lines JSONB := '[]'::JSONB;
  v_journal_id UUID;
  v_correction_id UUID;
BEGIN
  -- Strict backend Owner-only check
  v_role := public.get_user_role(p_business_id);
  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Permission denied: Hanya Owner yang dapat membatalkan pesanan selesai.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Alasan pembatalan wajib diisi (minimal 3 karakter).';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan tidak ditemukan.';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Hanya pesanan berstatus Completed yang dapat dibatalkan melalui fitur ini.';
  END IF;

  SELECT jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', COALESCE((SELECT jsonb_agg(to_jsonb(oi.*)) FROM public.order_items oi WHERE oi.order_id = p_order_id), '[]'::JSONB)
  ) INTO v_before_data;

  -- Return stock if requested
  IF p_return_stock THEN
    FOR v_ing IN
      SELECT ri.ingredient_id, SUM(ri.base_quantity * oi.quantity) AS return_qty
      FROM public.order_items oi
      JOIN public.recipe_items ri ON ri.recipe_id = oi.recipe_id
      WHERE oi.order_id = p_order_id AND oi.business_id = p_business_id AND oi.recipe_id IS NOT NULL
      GROUP BY ri.ingredient_id
    LOOP
      SELECT quantity_on_hand, average_cost INTO v_current_qty, v_avg_cost
      FROM public.inventory_balances
      WHERE business_id = p_business_id AND ingredient_id = v_ing.ingredient_id
      FOR UPDATE;

      v_current_qty := COALESCE(v_current_qty, 0);
      v_avg_cost := COALESCE(v_avg_cost, 0);
      v_new_qty := v_current_qty + v_ing.return_qty;
      v_returned_cogs := v_returned_cogs + ROUND(v_ing.return_qty * v_avg_cost, 2);

      INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
      VALUES (p_business_id, v_ing.ingredient_id, v_new_qty, v_avg_cost, ROUND(v_new_qty * v_avg_cost, 2))
      ON CONFLICT (business_id, ingredient_id) DO UPDATE
      SET quantity_on_hand = v_new_qty,
          total_value = ROUND(v_new_qty * inventory_balances.average_cost, 2);

      INSERT INTO public.inventory_movements (
        business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
        balance_after, reference_type, reference_id, is_override, override_reason, created_by
      ) VALUES (
        p_business_id, v_ing.ingredient_id, 'order_return'::public.inventory_movement_type,
        v_ing.return_qty, v_avg_cost, ROUND(v_ing.return_qty * v_avg_cost, 2),
        v_new_qty, 'order_void', p_order_id, FALSE, trim(p_reason), auth.uid()
      );

      v_stock_impact := v_stock_impact || jsonb_build_array(
        jsonb_build_object('ingredient_id', v_ing.ingredient_id, 'delta', v_ing.return_qty)
      );
    END LOOP;
  END IF;

  -- Safe void/cancel (no hard delete, do not mutate payments)
  UPDATE public.orders
  SET status = 'cancelled',
      cancelled_by = auth.uid(),
      cancelled_at = NOW(),
      cancel_reason = trim(p_reason),
      updated_at = NOW()
  WHERE id = p_order_id;

  -- Reverse Revenue -> Customer Advance, and COGS -> Inventory (if stock returned)
  v_adv_acct := public.get_system_account_id(p_business_id, 'CUSTOMER_ADVANCE');
  v_rev_acct := public.get_system_account_id(p_business_id, 'REVENUE');
  v_cogs_acct := public.get_system_account_id(p_business_id, 'COGS');
  v_inv_acct := public.get_system_account_id(p_business_id, 'INVENTORY');

  IF v_adv_acct IS NOT NULL AND v_rev_acct IS NOT NULL AND v_order.total_amount > 0 THEN
    v_journal_lines := v_journal_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_rev_acct, 'debit', v_order.total_amount, 'credit', 0, 'description', 'Pembalikan pendapatan (Void) ' || v_order.order_number),
      jsonb_build_object('account_id', v_adv_acct, 'debit', 0, 'credit', v_order.total_amount, 'description', 'Pembalikan uang muka (Void) ' || v_order.order_number)
    );
  END IF;

  IF v_cogs_acct IS NOT NULL AND v_inv_acct IS NOT NULL AND v_returned_cogs > 0 THEN
    v_journal_lines := v_journal_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_inv_acct, 'debit', v_returned_cogs, 'credit', 0, 'description', 'Pengembalian persediaan (Void) ' || v_order.order_number),
      jsonb_build_object('account_id', v_cogs_acct, 'debit', 0, 'credit', v_returned_cogs, 'description', 'Pembalikan HPP (Void) ' || v_order.order_number)
    );
  END IF;

  IF jsonb_array_length(v_journal_lines) > 0 THEN
    v_journal_id := public.create_and_post_system_journal(
      p_business_id,
      CURRENT_DATE,
      'Pembatalan pesanan selesai (Void) ' || v_order.order_number,
      'order_void',
      p_order_id,
      v_journal_lines
    );
  END IF;

  SELECT jsonb_build_object('order', to_jsonb(o.*))
  INTO v_after_data
  FROM public.orders o WHERE o.id = p_order_id;

  INSERT INTO public.order_corrections (
    business_id, order_id, correction_type, corrected_by, reason,
    before_data, after_data, financial_impact, stock_impact, status
  ) VALUES (
    p_business_id, p_order_id, 'void_completed', auth.uid(), trim(p_reason),
    v_before_data, v_after_data,
    jsonb_build_object(
      'voided_total', v_order.total_amount,
      'paid_amount', v_order.paid_amount,
      'returned_cogs', v_returned_cogs,
      'journal_entry_id', v_journal_id
    ),
    v_stock_impact,
    'applied'
  ) RETURNING id INTO v_correction_id;

  PERFORM public.write_audit_log(
    p_business_id, 'order.owner_void_completed', 'order', p_order_id,
    jsonb_build_object('status', 'completed', 'total_amount', v_order.total_amount),
    jsonb_build_object('status', 'cancelled', 'reason', trim(p_reason), 'correction_id', v_correction_id)
  );

  RETURN jsonb_build_object(
    'correction_id', v_correction_id,
    'order_id', p_order_id,
    'status', 'cancelled',
    'paid_amount', v_order.paid_amount,
    'returned_cogs', v_returned_cogs,
    'journal_entry_id', v_journal_id,
    'stock_impact', v_stock_impact
  );
END;
$$;
