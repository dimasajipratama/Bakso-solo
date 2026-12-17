-- 00005_orders_and_payments.sql
-- Customers, Orders, Order Items (with recipe/COGS snapshot), Payments, Payment Refunds

CREATE TABLE public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, id)
);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_number TEXT NOT NULL,
  customer_id UUID,
  status public.order_status NOT NULL DEFAULT 'pending',
  subtotal NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  total_cogs NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_cogs >= 0),
  notes TEXT,
  idempotency_key TEXT,
  stock_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  stock_override_used BOOLEAN NOT NULL DEFAULT FALSE,
  stock_override_reason TEXT,
  stock_override_by UUID REFERENCES public.profiles(id),
  created_by UUID REFERENCES public.profiles(id),
  completed_by UUID REFERENCES public.profiles(id),
  completed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES public.profiles(id),
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, order_number),
  UNIQUE (business_id, idempotency_key),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES public.customers(business_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_orders_business_status ON public.orders(business_id, status, created_at DESC);

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  product_id UUID NOT NULL,
  recipe_id UUID,
  product_name_snapshot TEXT NOT NULL,
  unit_price_snapshot NUMERIC(18, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(18, 2) NOT NULL CHECK (line_total >= 0),
  unit_cogs_snapshot NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (unit_cogs_snapshot >= 0),
  line_cogs_snapshot NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (line_cogs_snapshot >= 0),
  recipe_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, product_id) REFERENCES public.products(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, recipe_id) REFERENCES public.recipes(business_id, id) ON DELETE SET NULL
);

CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  payment_method public.payment_method NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  status public.payment_status NOT NULL DEFAULT 'verified',
  reference_number TEXT,
  idempotency_key TEXT,
  processed_by UUID REFERENCES public.profiles(id),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, idempotency_key),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_payments_order ON public.payments(business_id, order_id);

CREATE TABLE public.payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL,
  order_id UUID NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  idempotency_key TEXT,
  refunded_by UUID REFERENCES public.profiles(id),
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, idempotency_key),
  FOREIGN KEY (business_id, payment_id) REFERENCES public.payments(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id) ON DELETE RESTRICT
);
