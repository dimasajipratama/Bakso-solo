-- Add order_type and address snapshot to orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'dine_in'
    CHECK (order_type IN ('dine_in', 'pickup', 'delivery')),
  ADD COLUMN IF NOT EXISTS address TEXT;

-- Update create_order_atomic to accept and persist order_type and address
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_business_id UUID,
  p_customer_id UUID DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB, -- [{product_id, quantity}]
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_order_type TEXT DEFAULT 'dine_in',
  p_address TEXT DEFAULT NULL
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
  v_clean_address TEXT;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.create') THEN
    RAISE EXCEPTION 'Permission denied: orders.create';
  END IF;

  IF p_order_type NOT IN ('dine_in', 'pickup', 'delivery') THEN
    RAISE EXCEPTION 'Invalid order_type: %', p_order_type;
  END IF;

  v_clean_address := NULLIF(btrim(COALESCE(p_address, '')), '');

  IF p_order_type = 'delivery' AND v_clean_address IS NULL THEN
    RAISE EXCEPTION 'Alamat wajib diisi untuk pesanan delivery.';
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
    business_id, order_number, customer_id, status, notes, idempotency_key, created_by, order_type, address
  )
  VALUES (
    p_business_id, v_order_number, p_customer_id, 'pending', p_notes, p_idempotency_key, auth.uid(), p_order_type, v_clean_address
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
      RAISE EXCEPTION 'Product % not found or inactive.', v_item->>'product_id';
    END IF;

    SELECT id INTO v_recipe_id FROM public.recipes
    WHERE business_id = p_business_id AND product_id = v_product.id AND is_active = TRUE
    ORDER BY version DESC LIMIT 1;

    IF v_recipe_id IS NOT NULL THEN
      SELECT COALESCE(SUM(ri.quantity * COALESCE(ii.last_cost, ii.average_cost, 0)), 0),
             jsonb_agg(jsonb_build_object(
               'inventory_item_id', ri.inventory_item_id,
               'item_name', ii.name,
               'quantity', ri.quantity,
               'unit', ii.unit,
               'unit_cost', COALESCE(ii.last_cost, ii.average_cost, 0)
             ))
      INTO v_unit_cogs, v_recipe_snapshot
      FROM public.recipe_items ri
      JOIN public.inventory_items ii ON ii.id = ri.inventory_item_id
      WHERE ri.recipe_id = v_recipe_id;
    ELSE
      v_unit_cogs := 0;
      v_recipe_snapshot := NULL;
    END IF;

    v_line_total := ROUND(v_product.selling_price * v_qty, 2);
    v_line_cogs := ROUND(v_unit_cogs * v_qty, 2);

    INSERT INTO public.order_items (
      business_id, order_id, product_id, recipe_id,
      product_name_snapshot, unit_price_snapshot, quantity, line_total,
      unit_cogs_snapshot, line_cogs_snapshot, recipe_snapshot
    )
    VALUES (
      p_business_id, v_order_id, v_product.id, v_recipe_id,
      v_product.name, v_product.selling_price, v_qty, v_line_total,
      v_unit_cogs, v_line_cogs, v_recipe_snapshot
    );

    v_subtotal := v_subtotal + v_line_total;
    v_total_cogs := v_total_cogs + v_line_cogs;
  END LOOP;

  UPDATE public.orders
  SET subtotal = v_subtotal,
      total_amount = v_subtotal,
      total_cogs = v_total_cogs
  WHERE id = v_order_id;

  RETURN v_order_id;
END;
$$;
