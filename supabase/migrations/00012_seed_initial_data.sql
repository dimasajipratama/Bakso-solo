-- 00012_seed_initial_data.sql
-- Granular permissions catalog and default role_permissions matrix.

INSERT INTO public.permissions (key, module, description) VALUES
  ('dashboard.view', 'dashboard', 'View business dashboard and KPIs'),
  ('orders.view', 'orders', 'View orders and transaction history'),
  ('orders.create', 'orders', 'Create new orders'),
  ('orders.update', 'orders', 'Update draft/pending orders and complete orders'),
  ('orders.cancel', 'orders', 'Cancel orders'),
  ('payments.view', 'payments', 'View payments and refunds'),
  ('payments.process', 'payments', 'Process order payments'),
  ('payments.verify', 'payments', 'Verify QRIS/bank transfer payments'),
  ('payments.refund', 'payments', 'Issue payment refunds'),
  ('products.view', 'products', 'View products and categories'),
  ('products.create', 'products', 'Create products and categories'),
  ('products.update', 'products', 'Update products and prices'),
  ('products.archive', 'products', 'Archive/deactivate products'),
  ('recipes.view', 'recipes', 'View product recipes and COGS'),
  ('recipes.manage', 'recipes', 'Create and version product recipes'),
  ('inventory.view', 'inventory', 'View inventory balances and movements'),
  ('inventory.receive', 'inventory', 'Receive stock from purchases'),
  ('inventory.adjust', 'inventory', 'Perform stock adjustments'),
  ('inventory.override_stock', 'inventory', 'Override negative stock validation with reason'),
  ('purchasing.view', 'purchasing', 'View suppliers and purchase orders'),
  ('purchasing.create', 'purchasing', 'Create suppliers and purchase orders'),
  ('purchasing.approve', 'purchasing', 'Approve and pay supplier purchases'),
  ('finance.view', 'finance', 'View financial transactions and categories'),
  ('finance.create', 'finance', 'Record income and expense transactions'),
  ('finance.approve', 'finance', 'Approve financial transactions'),
  ('finance.delete', 'finance', 'Void/reverse financial transactions'),
  ('accounting.view', 'accounting', 'View COA, journals, and financial statements'),
  ('accounting.create_journal', 'accounting', 'Create draft journal entries'),
  ('accounting.post_journal', 'accounting', 'Post and reverse journal entries'),
  ('accounting.close_period', 'accounting', 'Close and reopen accounting periods'),
  ('shifts.open', 'shifts', 'Open a cash shift'),
  ('shifts.close', 'shifts', 'Close own cash shift'),
  ('shifts.reconcile', 'shifts', 'View all shifts and reconcile cash discrepancies'),
  ('staff.view', 'staff', 'View staff list and profiles'),
  ('staff.create', 'staff', 'Create new staff accounts'),
  ('staff.update', 'staff', 'Update staff profiles and roles'),
  ('staff.disable', 'staff', 'Disable/enable staff accounts'),
  ('staff.delete', 'staff', 'Remove staff members'),
  ('permissions.manage', 'staff', 'Manage per-user permission overrides'),
  ('settings.manage', 'settings', 'Manage business settings'),
  ('audit.view', 'audit', 'View append-only audit logs')
ON CONFLICT (key) DO NOTHING;

-- Owner gets all permissions
INSERT INTO public.role_permissions (role, permission_key)
SELECT 'owner'::public.app_role, key FROM public.permissions
ON CONFLICT DO NOTHING;

-- Admin gets operational, accounting, and staff management (except owner management enforced in Edge Function)
INSERT INTO public.role_permissions (role, permission_key)
SELECT 'admin'::public.app_role, key FROM public.permissions
WHERE key NOT IN ('settings.manage')
ON CONFLICT DO NOTHING;

-- PIC gets POS, shifts, and read-only product/inventory views
INSERT INTO public.role_permissions (role, permission_key)
VALUES
  ('pic', 'dashboard.view'),
  ('pic', 'orders.view'),
  ('pic', 'orders.create'),
  ('pic', 'orders.update'),
  ('pic', 'payments.view'),
  ('pic', 'payments.process'),
  ('pic', 'products.view'),
  ('pic', 'recipes.view'),
  ('pic', 'inventory.view'),
  ('pic', 'shifts.open'),
  ('pic', 'shifts.close')
ON CONFLICT DO NOTHING;
