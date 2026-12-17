-- 00009_security_and_rls.sql
-- Enable Row Level Security on all business tables and define strict policies.

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;

-- Profiles: users can view profiles in their business, update own profile
CREATE POLICY "profiles_select_member" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.business_members bm1
      JOIN public.business_members bm2 ON bm1.business_id = bm2.business_id
      WHERE bm1.user_id = auth.uid() AND bm1.is_active = TRUE
        AND bm2.user_id = profiles.id
    )
  );

CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Businesses & Settings
CREATE POLICY "businesses_select_member" ON public.businesses
  FOR SELECT TO authenticated
  USING (public.is_active_member(id));

CREATE POLICY "business_settings_select_member" ON public.business_settings
  FOR SELECT TO authenticated
  USING (public.is_active_member(business_id));

CREATE POLICY "business_settings_update_perm" ON public.business_settings
  FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'settings.manage'))
  WITH CHECK (public.has_permission(business_id, 'settings.manage'));

-- Business Members
CREATE POLICY "business_members_select" ON public.business_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission(business_id, 'staff.view'));

-- Permissions & Role Permissions (read-only for authenticated)
CREATE POLICY "permissions_select_auth" ON public.permissions
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "role_permissions_select_auth" ON public.role_permissions
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "user_permission_overrides_select" ON public.user_permission_overrides
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission(business_id, 'permissions.manage'));

-- Units & Conversions
CREATE POLICY "units_select_member" ON public.units
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));

CREATE POLICY "unit_conversions_select_member" ON public.unit_conversions
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));

-- Products, Categories, Ingredients, Recipes
CREATE POLICY "product_categories_select" ON public.product_categories
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "product_categories_write" ON public.product_categories
  FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'products.create') OR public.has_permission(business_id, 'products.update'))
  WITH CHECK (public.has_permission(business_id, 'products.create') OR public.has_permission(business_id, 'products.update'));

CREATE POLICY "products_select" ON public.products
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "products_insert" ON public.products
  FOR INSERT TO authenticated WITH CHECK (public.has_permission(business_id, 'products.create'));
CREATE POLICY "products_update" ON public.products
  FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'products.update'))
  WITH CHECK (public.has_permission(business_id, 'products.update'));

CREATE POLICY "product_price_history_select" ON public.product_price_history
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'products.view'));

CREATE POLICY "ingredients_select" ON public.ingredients
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "ingredients_write" ON public.ingredients
  FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'inventory.adjust') OR public.has_permission(business_id, 'inventory.receive'))
  WITH CHECK (public.has_permission(business_id, 'inventory.adjust') OR public.has_permission(business_id, 'inventory.receive'));

CREATE POLICY "recipes_select" ON public.recipes
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "recipes_write" ON public.recipes
  FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'recipes.manage'))
  WITH CHECK (public.has_permission(business_id, 'recipes.manage'));

CREATE POLICY "recipe_items_select" ON public.recipe_items
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "recipe_items_write" ON public.recipe_items
  FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'recipes.manage'))
  WITH CHECK (public.has_permission(business_id, 'recipes.manage'));

-- Inventory & Purchasing
CREATE POLICY "inventory_balances_select" ON public.inventory_balances
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));

CREATE POLICY "inventory_movements_select" ON public.inventory_movements
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'inventory.view'));

CREATE POLICY "suppliers_select" ON public.suppliers
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'purchasing.view'));
CREATE POLICY "suppliers_write" ON public.suppliers
  FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'purchasing.create'))
  WITH CHECK (public.has_permission(business_id, 'purchasing.create'));

CREATE POLICY "purchases_select" ON public.purchases
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'purchasing.view'));
CREATE POLICY "purchase_items_select" ON public.purchase_items
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'purchasing.view'));
CREATE POLICY "purchase_payments_select" ON public.purchase_payments
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'purchasing.view'));

-- Customers, Orders, Payments
CREATE POLICY "customers_select" ON public.customers
  FOR SELECT TO authenticated USING (public.is_active_member(business_id));
CREATE POLICY "customers_insert" ON public.customers
  FOR INSERT TO authenticated WITH CHECK (public.has_permission(business_id, 'orders.create'));

CREATE POLICY "orders_select" ON public.orders
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'orders.view'));
CREATE POLICY "order_items_select" ON public.order_items
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'orders.view'));
CREATE POLICY "payments_select" ON public.payments
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'payments.view'));
CREATE POLICY "payment_refunds_select" ON public.payment_refunds
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'payments.view'));

-- Cash Management
CREATE POLICY "cash_sessions_select" ON public.cash_sessions
  FOR SELECT TO authenticated
  USING (pic_user_id = auth.uid() OR public.has_permission(business_id, 'shifts.reconcile'));
CREATE POLICY "cash_movements_select" ON public.cash_movements
  FOR SELECT TO authenticated
  USING (public.is_active_member(business_id));

-- Accounting & Financial
CREATE POLICY "accounts_select" ON public.accounts
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'accounting.view'));
CREATE POLICY "accounting_periods_select" ON public.accounting_periods
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'accounting.view'));
CREATE POLICY "journal_entries_select" ON public.journal_entries
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'accounting.view'));
CREATE POLICY "journal_lines_select" ON public.journal_lines
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'accounting.view'));

CREATE POLICY "financial_categories_select" ON public.financial_categories
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'finance.view'));
CREATE POLICY "financial_transactions_select" ON public.financial_transactions
  FOR SELECT TO authenticated USING (public.has_permission(business_id, 'finance.view'));

-- Storage Buckets
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "product_images_public_read" ON storage.objects
  FOR SELECT TO public USING (bucket_id = 'product-images');

CREATE POLICY "product_images_auth_insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'product-images');

CREATE POLICY "receipts_auth_all" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'receipts')
  WITH CHECK (bucket_id = 'receipts');
