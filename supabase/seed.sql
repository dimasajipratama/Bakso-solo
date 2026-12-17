-- supabase/seed.sql
-- Optional local development seed for Bakso Solo Pojok Umah.
-- Note: The first Owner account is created securely via the `bootstrap-owner` Edge Function.

DO $$
DECLARE
  v_biz_id UUID := '11111111-1111-1111-1111-111111111111';
  v_g_id UUID;
  v_kg_id UUID;
  v_ml_id UUID;
  v_l_id UUID;
  v_pcs_id UUID;
BEGIN
  INSERT INTO public.businesses (id, name, slug, address, phone)
  VALUES (v_biz_id, 'Bakso Solo Pojok Umah', 'bakso-solo-pojok-umah', 'Jl. Pojok Umah No. 1', '081234567890')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.business_settings (business_id)
  VALUES (v_biz_id)
  ON CONFLICT (business_id) DO NOTHING;

  -- Units
  INSERT INTO public.units (business_id, code, name, dimension, is_base) VALUES
    (v_biz_id, 'g', 'Gram', 'mass', TRUE),
    (v_biz_id, 'kg', 'Kilogram', 'mass', FALSE),
    (v_biz_id, 'ml', 'Mililiter', 'volume', TRUE),
    (v_biz_id, 'l', 'Liter', 'volume', FALSE),
    (v_biz_id, 'pcs', 'Pcs', 'count', TRUE)
  ON CONFLICT (business_id, code) DO NOTHING;

  SELECT id INTO v_g_id FROM public.units WHERE business_id = v_biz_id AND code = 'g';
  SELECT id INTO v_kg_id FROM public.units WHERE business_id = v_biz_id AND code = 'kg';
  SELECT id INTO v_ml_id FROM public.units WHERE business_id = v_biz_id AND code = 'ml';
  SELECT id INTO v_l_id FROM public.units WHERE business_id = v_biz_id AND code = 'l';
  SELECT id INTO v_pcs_id FROM public.units WHERE business_id = v_biz_id AND code = 'pcs';

  INSERT INTO public.unit_conversions (business_id, from_unit_id, to_unit_id, multiplier) VALUES
    (v_biz_id, v_kg_id, v_g_id, 1000),
    (v_biz_id, v_l_id, v_ml_id, 1000)
  ON CONFLICT (business_id, from_unit_id, to_unit_id) DO NOTHING;

  -- Default Chart of Accounts for Bakso Solo Pojok Umah
  INSERT INTO public.accounts (business_id, code, name, account_type, normal_balance, system_code) VALUES
    (v_biz_id, '1101', 'Kas', 'asset', 'debit', 'CASH'),
    (v_biz_id, '1102', 'Bank', 'asset', 'debit', 'BANK'),
    (v_biz_id, '1103', 'QRIS Clearing', 'asset', 'debit', 'QRIS_CLEARING'),
    (v_biz_id, '1201', 'Persediaan Bahan Baku', 'asset', 'debit', 'INVENTORY'),
    (v_biz_id, '1301', 'Peralatan', 'asset', 'debit', NULL),
    (v_biz_id, '2101', 'Utang Usaha', 'liability', 'credit', 'AP'),
    (v_biz_id, '2102', 'Uang Muka Pelanggan', 'liability', 'credit', 'CUSTOMER_ADVANCE'),
    (v_biz_id, '3101', 'Modal Pemilik', 'equity', 'credit', 'OWNER_EQUITY'),
    (v_biz_id, '3201', 'Saldo Laba', 'equity', 'credit', 'RETAINED_EARNINGS'),
    (v_biz_id, '4101', 'Pendapatan Penjualan', 'revenue', 'credit', 'REVENUE'),
    (v_biz_id, '5101', 'HPP', 'cogs', 'debit', 'COGS'),
    (v_biz_id, '6101', 'Beban Gaji', 'expense', 'debit', NULL),
    (v_biz_id, '6102', 'Beban Listrik dan Air', 'expense', 'debit', NULL),
    (v_biz_id, '6103', 'Beban Gas', 'expense', 'debit', NULL),
    (v_biz_id, '6199', 'Beban Operasional Lainnya', 'expense', 'debit', NULL)
  ON CONFLICT (business_id, code) DO NOTHING;

  -- Default Product Categories
  INSERT INTO public.product_categories (business_id, name, sort_order) VALUES
    (v_biz_id, 'Bakso', 1),
    (v_biz_id, 'Mie Ayam', 2),
    (v_biz_id, 'Minuman', 3),
    (v_biz_id, 'Tambahan', 4)
  ON CONFLICT (business_id, name) DO NOTHING;
END $$;
