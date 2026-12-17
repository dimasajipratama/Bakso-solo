# Database Schema — Bakso Solo Pojok Umah

Seluruh tabel bisnis menggunakan:
- `UUID` primary key (`gen_random_uuid()`)
- `business_id` untuk isolasi data
- `NUMERIC(18, 2)` untuk uang dan `NUMERIC(18, 4)` untuk kuantitas stok
- Row Level Security (RLS) aktif pada seluruh tabel

## Kelompok Tabel
1. **Identity & Access**: `businesses`, `business_settings`, `profiles`, `business_members`, `permissions`, `role_permissions`, `user_permission_overrides`
2. **Products & Recipes**: `units`, `unit_conversions`, `ingredients`, `product_categories`, `products`, `product_price_history`, `recipes`, `recipe_items`
3. **Inventory & Purchasing**: `inventory_balances`, `inventory_movements`, `suppliers`, `purchases`, `purchase_items`, `purchase_payments`
4. **Orders & Payments**: `customers`, `orders`, `order_items`, `payments`, `payment_refunds`
5. **Cash Management**: `cash_sessions`, `cash_movements`
6. **Accounting & Finance**: `accounts`, `accounting_periods`, `journal_entries`, `journal_lines`, `financial_categories`, `financial_transactions`
7. **Audit**: `audit_logs` (append-only)
