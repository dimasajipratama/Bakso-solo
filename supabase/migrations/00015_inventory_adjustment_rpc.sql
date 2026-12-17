-- 00015_inventory_adjustment_rpc.sql
-- Atomic RPC for manual inventory stock adjustment & initial stock/cost setup

CREATE OR REPLACE FUNCTION public.adjust_inventory_atomic(
  p_business_id UUID,
  p_ingredient_id UUID,
  p_quantity_delta NUMERIC(18, 4),
  p_unit_cost NUMERIC(18, 4) DEFAULT NULL,
  p_movement_type public.inventory_movement_type DEFAULT 'adjustment_in',
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur_qty NUMERIC(18, 4);
  v_cur_avg NUMERIC(18, 4);
  v_new_qty NUMERIC(18, 4);
  v_new_avg NUMERIC(18, 4);
  v_effective_cost NUMERIC(18, 4);
  v_movement_id UUID;
BEGIN
  IF NOT public.has_permission(p_business_id, 'inventory.adjust') THEN
    RAISE EXCEPTION 'Permission denied: inventory.adjust';
  END IF;

  SELECT quantity_on_hand, average_cost INTO v_cur_qty, v_cur_avg
  FROM public.inventory_balances
  WHERE business_id = p_business_id AND ingredient_id = p_ingredient_id
  FOR UPDATE;

  v_cur_qty := COALESCE(v_cur_qty, 0);
  v_cur_avg := COALESCE(v_cur_avg, 0);
  v_new_qty := v_cur_qty + p_quantity_delta;

  IF p_unit_cost IS NOT NULL AND p_unit_cost >= 0 THEN
    IF p_quantity_delta > 0 AND v_new_qty > 0 THEN
      v_new_avg := ROUND(((GREATEST(v_cur_qty, 0) * v_cur_avg) + (p_quantity_delta * p_unit_cost)) / v_new_qty, 4);
    ELSE
      v_new_avg := p_unit_cost;
    END IF;
    v_effective_cost := p_unit_cost;
  ELSE
    v_new_avg := v_cur_avg;
    v_effective_cost := v_cur_avg;
  END IF;

  INSERT INTO public.inventory_balances (business_id, ingredient_id, quantity_on_hand, average_cost, total_value)
  VALUES (p_business_id, p_ingredient_id, v_new_qty, v_new_avg, ROUND(v_new_qty * v_new_avg, 2))
  ON CONFLICT (business_id, ingredient_id) DO UPDATE
  SET quantity_on_hand = v_new_qty,
      average_cost = v_new_avg,
      total_value = ROUND(v_new_qty * v_new_avg, 2);

  INSERT INTO public.inventory_movements (
    business_id, ingredient_id, movement_type, quantity_delta, unit_cost, total_cost,
    balance_after, reference_type, notes, created_by
  )
  VALUES (
    p_business_id, p_ingredient_id, p_movement_type, p_quantity_delta, v_effective_cost,
    ROUND(ABS(p_quantity_delta) * v_effective_cost, 2),
    v_new_qty, 'manual_adjustment', p_notes, auth.uid()
  )
  RETURNING id INTO v_movement_id;

  PERFORM public.write_audit_log(
    p_business_id,
    'inventory.adjust',
    'ingredient',
    p_ingredient_id,
    jsonb_build_object('quantity_on_hand', v_cur_qty, 'average_cost', v_cur_avg),
    jsonb_build_object('quantity_on_hand', v_new_qty, 'average_cost', v_new_avg, 'delta', p_quantity_delta)
  );

  RETURN v_movement_id;
END;
$$;
