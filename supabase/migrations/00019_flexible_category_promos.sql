-- ============================================================================
-- 00019_flexible_category_promos.sql
-- Flexible Category-Based Promos: trigger categories, reward types, order types,
-- priority, per-transaction limits, and atomic server-side validation.
-- ============================================================================

-- 1. Extend promos table with flexible configuration columns
-- Keep existing columns intact for backward compatibility with existing promos.
ALTER TABLE public.promos
  ADD COLUMN IF NOT EXISTS trigger_category_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
  ADD COLUMN IF NOT EXISTS trigger_match_mode TEXT NOT NULL DEFAULT 'combined'
    CHECK (trigger_match_mode IN ('combined', 'any_single')),
  ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'free_product'
    CHECK (reward_type IN ('free_product', 'percentage_discount', 'fixed_discount')),
  ADD COLUMN IF NOT EXISTS reward_category_id UUID REFERENCES public.product_categories(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS discount_percentage NUMERIC(5, 2) CHECK (discount_percentage IS NULL OR (discount_percentage > 0 AND discount_percentage <= 100)),
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18, 2) CHECK (discount_amount IS NULL OR discount_amount > 0),
  ADD COLUMN IF NOT EXISTS discount_scope TEXT NOT NULL DEFAULT 'all_items'
    CHECK (discount_scope IN ('all_items', 'limited_items')),
  ADD COLUMN IF NOT EXISTS discount_max_items INTEGER CHECK (discount_max_items IS NULL OR discount_max_items >= 1),
  ADD COLUMN IF NOT EXISTS allowed_order_types TEXT[] NOT NULL DEFAULT ARRAY['dine_in', 'pickup', 'delivery']::TEXT[],
  ADD COLUMN IF NOT EXISTS max_uses_per_order INTEGER NOT NULL DEFAULT 1 CHECK (max_uses_per_order >= 1),
  ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_order_amount NUMERIC(18, 2) CHECK (min_order_amount IS NULL OR min_order_amount >= 0),
  ADD COLUMN IF NOT EXISTS max_discount_amount NUMERIC(18, 2) CHECK (max_discount_amount IS NULL OR max_discount_amount >= 0);

-- Allow free_product_id to be NULL when using category-based or discount promos
ALTER TABLE public.promos
  ALTER COLUMN free_product_id DROP NOT NULL,
  ALTER COLUMN free_quantity SET DEFAULT 1;

-- Ensure allowed_order_types only contains valid order types
ALTER TABLE public.promos
  DROP CONSTRAINT IF EXISTS chk_promo_allowed_order_types;
ALTER TABLE public.promos
  ADD CONSTRAINT chk_promo_allowed_order_types
  CHECK (
    array_length(allowed_order_types, 1) >= 1
    AND allowed_order_types <@ ARRAY['dine_in', 'pickup', 'delivery']::TEXT[]
  );

-- 2. Extend orders and order_promos for discount & category snapshot
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);

ALTER TABLE public.order_promos
  ALTER COLUMN free_product_id DROP NOT NULL,
  ALTER COLUMN free_product_name_snapshot DROP NOT NULL,
  ALTER COLUMN free_quantity SET DEFAULT 0;

ALTER TABLE public.order_promos
  ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'free_product',
  ADD COLUMN IF NOT EXISTS trigger_category_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
  ADD COLUMN IF NOT EXISTS reward_category_id UUID,
  ADD COLUMN IF NOT EXISTS order_type TEXT;

-- 3. Update create_order_atomic to evaluate flexible category-based promos
-- Accepts optional p_selected_free_items JSONB: [{"promo_id": "...", "product_id": "..."}]
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_business_id UUID,
  p_customer_id UUID DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB, -- [{product_id, quantity}]
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_order_type TEXT DEFAULT 'dine_in',
  p_address TEXT DEFAULT NULL,
  p_selected_free_items JSONB DEFAULT '[]'::JSONB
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
  v_free_product public.products%ROWTYPE;
  v_recipe_id UUID;
  v_recipe_snapshot JSONB;
  v_unit_cogs NUMERIC(18, 4);
  v_qty NUMERIC(18, 4);
  v_line_total NUMERIC(18, 2);
  v_line_cogs NUMERIC(18, 2);
  v_subtotal NUMERIC(18, 2) := 0;
  v_total_discount NUMERIC(18, 2) := 0;
  v_total_cogs NUMERIC(18, 2) := 0;
  v_clean_address TEXT;
  v_promo public.promos%ROWTYPE;
  v_qualifying_qty NUMERIC(18, 4);
  v_applications INTEGER;
  v_free_qty INTEGER;
  v_selected_free_product_id UUID;
  v_promo_discount NUMERIC(18, 2);
  v_reward_item_qty NUMERIC(18, 4);
  v_remaining_discount_items NUMERIC(18, 4);
  v_item_discount NUMERIC(18, 2);
  v_reward_rec RECORD;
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

  -- Insert paid order items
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
      unit_cogs_snapshot, line_cogs_snapshot, recipe_snapshot, is_promo_item, promo_id
    )
    VALUES (
      p_business_id, v_order_id, v_product.id, v_recipe_id,
      v_product.name, v_product.selling_price, v_qty, v_line_total,
      v_unit_cogs, v_line_cogs, v_recipe_snapshot, FALSE, NULL
    );

    v_subtotal := v_subtotal + v_line_total;
    v_total_cogs := v_total_cogs + v_line_cogs;
  END LOOP;

  -- Evaluate and apply eligible active promos atomically, ordered by priority DESC
  FOR v_promo IN
    SELECT * FROM public.promos
    WHERE business_id = p_business_id
      AND is_active = TRUE
      AND NOW() >= start_date
      AND NOW() <= end_date
      AND (usage_limit IS NULL OR usage_count < usage_limit)
      AND p_order_type = ANY(allowed_order_types)
    ORDER BY priority DESC, created_at ASC
    FOR UPDATE
  LOOP
    -- Check minimum order amount
    IF v_promo.min_order_amount IS NOT NULL AND v_subtotal < v_promo.min_order_amount THEN
      CONTINUE;
    END IF;

    -- Determine qualifying quantity from non-promo items
    IF array_length(v_promo.trigger_category_ids, 1) IS NOT NULL AND array_length(v_promo.trigger_category_ids, 1) > 0 THEN
      IF v_promo.trigger_match_mode = 'any_single' THEN
        SELECT COALESCE(MAX(cat_qty), 0) INTO v_qualifying_qty
        FROM (
          SELECT p.category_id, SUM(oi.quantity) AS cat_qty
          FROM public.order_items oi
          JOIN public.products p ON p.id = oi.product_id
          WHERE oi.order_id = v_order_id
            AND oi.is_promo_item = FALSE
            AND p.category_id = ANY(v_promo.trigger_category_ids)
          GROUP BY p.category_id
        ) sub;
      ELSE
        SELECT COALESCE(SUM(oi.quantity), 0) INTO v_qualifying_qty
        FROM public.order_items oi
        JOIN public.products p ON p.id = oi.product_id
        WHERE oi.order_id = v_order_id
          AND oi.is_promo_item = FALSE
          AND p.category_id = ANY(v_promo.trigger_category_ids);
      END IF;
    ELSIF v_promo.applies_to_all_products THEN
      SELECT COALESCE(SUM(quantity), 0) INTO v_qualifying_qty
      FROM public.order_items
      WHERE order_id = v_order_id AND is_promo_item = FALSE;
    ELSE
      SELECT COALESCE(SUM(quantity), 0) INTO v_qualifying_qty
      FROM public.order_items
      WHERE order_id = v_order_id
        AND is_promo_item = FALSE
        AND product_id = v_promo.qualifying_product_id;
    END IF;

    IF v_qualifying_qty < v_promo.min_quantity THEN
      CONTINUE;
    END IF;

    -- Calculate how many times promo can apply (capped by max_uses_per_order)
    IF v_promo.promo_type = 'buy_x_get_y' THEN
      v_applications := LEAST(FLOOR(v_qualifying_qty / v_promo.min_quantity)::INTEGER, v_promo.max_uses_per_order);
    ELSE
      v_applications := 1;
    END IF;

    IF v_applications <= 0 THEN
      CONTINUE;
    END IF;

    IF v_promo.reward_type = 'free_product' THEN
      v_free_qty := v_applications * v_promo.free_quantity;
      IF v_free_qty <= 0 THEN
        CONTINUE;
      END IF;

      -- Check if client selected a specific free product from the reward category
      v_selected_free_product_id := NULL;
      IF p_selected_free_items IS NOT NULL AND jsonb_typeof(p_selected_free_items) = 'array' THEN
        SELECT (elem->>'product_id')::UUID INTO v_selected_free_product_id
        FROM jsonb_array_elements(p_selected_free_items) AS elem
        WHERE (elem->>'promo_id')::UUID = v_promo.id
        LIMIT 1;
      END IF;

      IF v_selected_free_product_id IS NOT NULL THEN
        SELECT * INTO v_free_product FROM public.products
        WHERE id = v_selected_free_product_id
          AND business_id = p_business_id
          AND is_active = TRUE
          AND (v_promo.reward_category_id IS NULL OR category_id = v_promo.reward_category_id);
      ELSIF v_promo.free_product_id IS NOT NULL THEN
        SELECT * INTO v_free_product FROM public.products
        WHERE id = v_promo.free_product_id AND business_id = p_business_id AND is_active = TRUE;
      ELSIF v_promo.reward_category_id IS NOT NULL THEN
        SELECT * INTO v_free_product FROM public.products
        WHERE category_id = v_promo.reward_category_id AND business_id = p_business_id AND is_active = TRUE
        ORDER BY selling_price ASC, name ASC
        LIMIT 1;
      ELSE
        CONTINUE;
      END IF;

      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      SELECT id INTO v_recipe_id FROM public.recipes
      WHERE business_id = p_business_id AND product_id = v_free_product.id AND is_active = TRUE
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

      v_line_cogs := ROUND(v_unit_cogs * v_free_qty, 2);

      INSERT INTO public.order_items (
        business_id, order_id, product_id, recipe_id,
        product_name_snapshot, unit_price_snapshot, quantity, line_total,
        unit_cogs_snapshot, line_cogs_snapshot, recipe_snapshot, is_promo_item, promo_id
      )
      VALUES (
        p_business_id, v_order_id, v_free_product.id, v_recipe_id,
        v_free_product.name, 0, v_free_qty, 0,
        v_unit_cogs, v_line_cogs, v_recipe_snapshot, TRUE, v_promo.id
      );

      INSERT INTO public.order_promos (
        business_id, order_id, promo_id, promo_name_snapshot,
        free_product_id, free_product_name_snapshot, free_quantity, discount_value,
        reward_type, trigger_category_ids, reward_category_id, order_type
      )
      VALUES (
        p_business_id, v_order_id, v_promo.id, v_promo.name,
        v_free_product.id, v_free_product.name, v_free_qty, ROUND(v_free_product.selling_price * v_free_qty, 2),
        v_promo.reward_type, v_promo.trigger_category_ids, v_promo.reward_category_id, p_order_type
      );

      v_total_cogs := v_total_cogs + v_line_cogs;

    ELSE
      -- percentage_discount or fixed_discount on reward_category_id
      v_promo_discount := 0;
      v_remaining_discount_items := CASE
        WHEN v_promo.discount_scope = 'limited_items' AND v_promo.discount_max_items IS NOT NULL
          THEN v_promo.discount_max_items * v_applications
        ELSE 999999
      END;

      FOR v_reward_rec IN
        SELECT oi.id, oi.quantity, oi.unit_price_snapshot, oi.line_total
        FROM public.order_items oi
        JOIN public.products p ON p.id = oi.product_id
        WHERE oi.order_id = v_order_id
          AND oi.is_promo_item = FALSE
          AND (v_promo.reward_category_id IS NULL OR p.category_id = v_promo.reward_category_id)
        ORDER BY oi.unit_price_snapshot ASC
      LOOP
        EXIT WHEN v_remaining_discount_items <= 0;
        v_reward_item_qty := LEAST(v_reward_rec.quantity, v_remaining_discount_items);
        IF v_promo.reward_type = 'percentage_discount' THEN
          v_item_discount := ROUND(v_reward_rec.unit_price_snapshot * v_reward_item_qty * (COALESCE(v_promo.discount_percentage, 0) / 100.0), 2);
        ELSE
          v_item_discount := LEAST(ROUND(v_reward_rec.unit_price_snapshot * v_reward_item_qty, 2), COALESCE(v_promo.discount_amount, 0));
        END IF;
        v_promo_discount := v_promo_discount + v_item_discount;
        v_remaining_discount_items := v_remaining_discount_items - v_reward_item_qty;
      END LOOP;

      IF v_promo.max_discount_amount IS NOT NULL THEN
        v_promo_discount := LEAST(v_promo_discount, v_promo.max_discount_amount);
      END IF;

      -- Never exceed remaining subtotal
      v_promo_discount := LEAST(v_promo_discount, GREATEST(0, v_subtotal - v_total_discount));

      IF v_promo_discount <= 0 THEN
        CONTINUE;
      END IF;

      v_total_discount := v_total_discount + v_promo_discount;

      INSERT INTO public.order_promos (
        business_id, order_id, promo_id, promo_name_snapshot,
        free_product_id, free_product_name_snapshot, free_quantity, discount_value,
        reward_type, trigger_category_ids, reward_category_id, order_type
      )
      VALUES (
        p_business_id, v_order_id, v_promo.id, v_promo.name,
        NULL, NULL, 0, v_promo_discount,
        v_promo.reward_type, v_promo.trigger_category_ids, v_promo.reward_category_id, p_order_type
      );
    END IF;

    UPDATE public.promos
    SET usage_count = usage_count + 1
    WHERE id = v_promo.id;
  END LOOP;

  UPDATE public.orders
  SET subtotal = v_subtotal,
      discount_amount = v_total_discount,
      total_amount = GREATEST(0, v_subtotal - v_total_discount),
      total_cogs = v_total_cogs
  WHERE id = v_order_id;

  RETURN v_order_id;
END;
$$;
