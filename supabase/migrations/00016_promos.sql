-- ============================================================================
-- 00016_promos.sql
-- Manajemen Promo: tables, RLS, audit log trigger, and atomic order integration
-- ============================================================================

-- 1. Promos table
CREATE TABLE IF NOT EXISTS public.promos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  promo_type TEXT NOT NULL CHECK (promo_type IN ('buy_x_get_y', 'min_purchase_free_product')),
  applies_to_all_products BOOLEAN NOT NULL DEFAULT FALSE,
  qualifying_product_id UUID,
  min_quantity INTEGER NOT NULL CHECK (min_quantity >= 1),
  free_product_id UUID NOT NULL,
  free_quantity INTEGER NOT NULL CHECK (free_quantity >= 1),
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit >= 1),
  usage_count INTEGER NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id),
  updated_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, id),
  CONSTRAINT chk_promo_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_promo_qualifying_product CHECK (
    (applies_to_all_products = TRUE AND qualifying_product_id IS NULL)
    OR (applies_to_all_products = FALSE AND qualifying_product_id IS NOT NULL)
  ),
  FOREIGN KEY (business_id, qualifying_product_id) REFERENCES public.products(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, free_product_id) REFERENCES public.products(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_promos_business_active
  ON public.promos(business_id, is_active, start_date, end_date);

DROP TRIGGER IF EXISTS trg_promos_updated_at ON public.promos;
CREATE TRIGGER trg_promos_updated_at
  BEFORE UPDATE ON public.promos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Order promos snapshot table
CREATE TABLE IF NOT EXISTS public.order_promos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  promo_id UUID NOT NULL REFERENCES public.promos(id) ON DELETE RESTRICT,
  promo_name_snapshot TEXT NOT NULL,
  free_product_id UUID NOT NULL,
  free_product_name_snapshot TEXT NOT NULL,
  free_quantity NUMERIC(18, 4) NOT NULL CHECK (free_quantity > 0),
  discount_value NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, free_product_id) REFERENCES public.products(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_order_promos_order ON public.order_promos(order_id);

-- 3. Add promo metadata columns to order_items
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS is_promo_item BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS promo_id UUID REFERENCES public.promos(id) ON DELETE SET NULL;

-- 4. RLS Policies: Owner-only write for promos; active members can read
ALTER TABLE public.promos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_promos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS promos_select_member ON public.promos;
CREATE POLICY promos_select_member ON public.promos
  FOR SELECT
  USING (public.is_active_member(business_id));

DROP POLICY IF EXISTS promos_insert_owner ON public.promos;
CREATE POLICY promos_insert_owner ON public.promos
  FOR INSERT
  WITH CHECK (public.get_user_role(business_id) = 'owner');

DROP POLICY IF EXISTS promos_update_owner ON public.promos;
CREATE POLICY promos_update_owner ON public.promos
  FOR UPDATE
  USING (public.get_user_role(business_id) = 'owner')
  WITH CHECK (public.get_user_role(business_id) = 'owner');

DROP POLICY IF EXISTS promos_delete_owner ON public.promos;
CREATE POLICY promos_delete_owner ON public.promos
  FOR DELETE
  USING (public.get_user_role(business_id) = 'owner');

DROP POLICY IF EXISTS order_promos_select_member ON public.order_promos;
CREATE POLICY order_promos_select_member ON public.order_promos
  FOR SELECT
  USING (public.is_active_member(business_id));

-- 5. Audit log trigger for promo configuration changes
CREATE OR REPLACE FUNCTION public.audit_promo_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      NEW.business_id,
      'promo.created',
      'promo',
      NEW.id,
      NULL,
      to_jsonb(NEW)
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Skip audit log if only usage_count changed during order creation
    IF (to_jsonb(OLD) - 'usage_count' - 'updated_at') IS DISTINCT FROM (to_jsonb(NEW) - 'usage_count' - 'updated_at') THEN
      PERFORM public.write_audit_log(
        NEW.business_id,
        'promo.updated',
        'promo',
        NEW.id,
        to_jsonb(OLD),
        to_jsonb(NEW)
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.write_audit_log(
      OLD.business_id,
      'promo.deleted',
      'promo',
      OLD.id,
      to_jsonb(OLD),
      NULL
    );
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_promo_changes ON public.promos;
CREATE TRIGGER trg_audit_promo_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.promos
  FOR EACH ROW EXECUTE FUNCTION public.audit_promo_changes();

-- 6. Update create_order_atomic to evaluate and apply active promos atomically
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
  v_free_product public.products%ROWTYPE;
  v_recipe_id UUID;
  v_recipe_snapshot JSONB;
  v_unit_cogs NUMERIC(18, 4);
  v_qty NUMERIC(18, 4);
  v_line_total NUMERIC(18, 2);
  v_line_cogs NUMERIC(18, 2);
  v_subtotal NUMERIC(18, 2) := 0;
  v_total_cogs NUMERIC(18, 2) := 0;
  v_clean_address TEXT;
  v_promo public.promos%ROWTYPE;
  v_qualifying_qty NUMERIC(18, 4);
  v_free_qty INTEGER;
  v_applied_product_ids UUID[] := '{}'::UUID[];
  v_applied_all_promo BOOLEAN := FALSE;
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

  -- Evaluate and apply eligible active promos atomically
  FOR v_promo IN
    SELECT * FROM public.promos
    WHERE business_id = p_business_id
      AND is_active = TRUE
      AND NOW() >= start_date
      AND NOW() <= end_date
      AND (usage_limit IS NULL OR usage_count < usage_limit)
    ORDER BY applies_to_all_products ASC, created_at ASC
    FOR UPDATE
  LOOP
    -- Prevent double promo on same product or multiple all-product promos
    IF v_promo.applies_to_all_products THEN
      IF v_applied_all_promo THEN
        CONTINUE;
      END IF;
      SELECT COALESCE(SUM(quantity), 0) INTO v_qualifying_qty
      FROM public.order_items
      WHERE order_id = v_order_id AND is_promo_item = FALSE;
    ELSE
      IF v_promo.qualifying_product_id = ANY(v_applied_product_ids) THEN
        CONTINUE;
      END IF;
      SELECT COALESCE(SUM(quantity), 0) INTO v_qualifying_qty
      FROM public.order_items
      WHERE order_id = v_order_id
        AND is_promo_item = FALSE
        AND product_id = v_promo.qualifying_product_id;
    END IF;

    IF v_qualifying_qty < v_promo.min_quantity THEN
      CONTINUE;
    END IF;

    IF v_promo.promo_type = 'buy_x_get_y' THEN
      v_free_qty := FLOOR(v_qualifying_qty / v_promo.min_quantity)::INTEGER * v_promo.free_quantity;
    ELSE
      v_free_qty := v_promo.free_quantity;
    END IF;

    IF v_free_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_free_product FROM public.products
    WHERE id = v_promo.free_product_id AND business_id = p_business_id AND is_active = TRUE;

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

    -- Insert free promo item with Rp0 price and full COGS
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
      free_product_id, free_product_name_snapshot, free_quantity, discount_value
    )
    VALUES (
      p_business_id, v_order_id, v_promo.id, v_promo.name,
      v_free_product.id, v_free_product.name, v_free_qty, ROUND(v_free_product.selling_price * v_free_qty, 2)
    );

    UPDATE public.promos
    SET usage_count = usage_count + 1
    WHERE id = v_promo.id;

    v_total_cogs := v_total_cogs + v_line_cogs;

    IF v_promo.applies_to_all_products THEN
      v_applied_all_promo := TRUE;
    ELSE
      v_applied_product_ids := array_append(v_applied_product_ids, v_promo.qualifying_product_id);
    END IF;
  END LOOP;

  UPDATE public.orders
  SET subtotal = v_subtotal,
      total_amount = v_subtotal,
      total_cogs = v_total_cogs
  WHERE id = v_order_id;

  RETURN v_order_id;
END;
$$;
