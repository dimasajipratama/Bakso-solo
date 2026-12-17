-- 00004_inventory_and_purchasing.sql
-- Inventory Balances (cached atomic), Inventory Movements (ledger), Suppliers, Purchases, Purchase Items, Purchase Payments

CREATE TABLE public.inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL,
  quantity_on_hand NUMERIC(18, 4) NOT NULL DEFAULT 0,
  average_cost NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
  total_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, ingredient_id),
  FOREIGN KEY (business_id, ingredient_id) REFERENCES public.ingredients(business_id, id) ON DELETE CASCADE
);

CREATE TRIGGER trg_inventory_balances_updated_at
  BEFORE UPDATE ON public.inventory_balances
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL,
  movement_type public.inventory_movement_type NOT NULL,
  quantity_delta NUMERIC(18, 4) NOT NULL,
  unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  total_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  balance_after NUMERIC(18, 4) NOT NULL,
  reference_type TEXT,
  reference_id UUID,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, ingredient_id) REFERENCES public.ingredients(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_inventory_movements_ingredient ON public.inventory_movements(business_id, ingredient_id, created_at DESC);

-- Suppliers
CREATE TABLE public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, id)
);

CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Purchases
CREATE TABLE public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL,
  purchase_number TEXT NOT NULL,
  payment_type public.purchase_payment_type NOT NULL DEFAULT 'cash',
  status public.purchase_status NOT NULL DEFAULT 'received',
  total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date DATE,
  notes TEXT,
  idempotency_key TEXT,
  received_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, purchase_number),
  UNIQUE (business_id, idempotency_key),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, supplier_id) REFERENCES public.suppliers(business_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_purchases_updated_at
  BEFORE UPDATE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL,
  ingredient_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  base_quantity NUMERIC(18, 4) NOT NULL CHECK (base_quantity > 0),
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  total_cost NUMERIC(18, 2) NOT NULL CHECK (total_cost >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, purchase_id) REFERENCES public.purchases(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, ingredient_id) REFERENCES public.ingredients(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, unit_id) REFERENCES public.units(business_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.purchase_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  payment_method public.payment_method NOT NULL,
  reference_number TEXT,
  notes TEXT,
  idempotency_key TEXT,
  paid_by UUID REFERENCES public.profiles(id),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, idempotency_key),
  FOREIGN KEY (business_id, purchase_id) REFERENCES public.purchases(business_id, id) ON DELETE RESTRICT
);
