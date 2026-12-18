import { describe, it, expect } from 'vitest';
import {
  evaluatePromosForCart,
  formatPromoRulePreview,
  getPromoStatus,
  type ProductLookup,
  type PromoRecord,
} from '../src/features/promos/promoUtils';

const NOW = new Date('2026-12-18T10:00:00.000Z');

const CAT_BAKSO = 'cat-bakso';
const CAT_MAKANAN = 'cat-makanan';
const CAT_MINUMAN = 'cat-minuman';
const CAT_EMPTY = 'cat-empty';

const PRODUCTS: Record<string, ProductLookup> = {
  'prod-bakso-urat': {
    id: 'prod-bakso-urat',
    name: 'Bakso Urat',
    selling_price: 20000,
    category_id: CAT_BAKSO,
    is_active: true,
  },
  'prod-bakso-halus': {
    id: 'prod-bakso-halus',
    name: 'Bakso Halus',
    selling_price: 18000,
    category_id: CAT_BAKSO,
    is_active: true,
  },
  'prod-mie-ayam': {
    id: 'prod-mie-ayam',
    name: 'Mie Ayam',
    selling_price: 15000,
    category_id: CAT_MAKANAN,
    is_active: true,
  },
  'prod-es-teh': {
    id: 'prod-es-teh',
    name: 'Es Teh Manis',
    selling_price: 5000,
    category_id: CAT_MINUMAN,
    is_active: true,
  },
  'prod-es-jeruk': {
    id: 'prod-es-jeruk',
    name: 'Es Jeruk',
    selling_price: 8000,
    category_id: CAT_MINUMAN,
    is_active: true,
  },
};

function makePromo(overrides: Partial<PromoRecord> = {}): PromoRecord {
  return {
    id: 'promo-1',
    business_id: 'biz-1',
    name: 'Promo Test',
    description: null,
    promo_type: 'buy_x_get_y',
    applies_to_all_products: true,
    qualifying_product_id: null,
    trigger_category_ids: [CAT_BAKSO],
    trigger_match_mode: 'combined',
    min_quantity: 2,
    reward_type: 'free_product',
    reward_category_id: CAT_MINUMAN,
    free_product_id: null,
    free_quantity: 1,
    discount_percentage: null,
    discount_amount: null,
    discount_scope: 'all_items',
    discount_max_items: null,
    allowed_order_types: ['dine_in', 'pickup', 'delivery'],
    max_uses_per_order: 1,
    priority: 0,
    min_order_amount: null,
    max_discount_amount: null,
    start_date: '2026-12-01T00:00:00.000Z',
    end_date: '2026-12-31T23:59:59.000Z',
    usage_limit: null,
    usage_count: 0,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Flexible Category-Based Promos', () => {
  it('1. Pembelian memenuhi syarat kategori & hadiah gratis diberikan', () => {
    const promo = makePromo({
      name: 'Beli 2 Bakso Gratis 1 Minuman',
      allowed_order_types: ['delivery'],
    });

    const applied = evaluatePromosForCart(
      [promo],
      [
        { product_id: 'prod-bakso-urat', quantity: 1 },
        { product_id: 'prod-bakso-halus', quantity: 1 },
      ],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );

    expect(applied).toHaveLength(1);
    expect(applied[0].free_quantity).toBe(1);
    expect(applied[0].eligible_free_products.length).toBe(2);
    expect(applied[0].free_product_id).toBe('prod-es-teh'); // cheapest default
  });

  it('1b. Pelanggan dapat memilih produk hadiah dari kategori hadiah', () => {
    const promo = makePromo({ allowed_order_types: ['delivery'] });
    const applied = evaluatePromosForCart(
      [promo],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      {
        orderType: 'delivery',
        selectedFreeProducts: { [promo.id]: 'prod-es-jeruk' },
        now: NOW,
      }
    );

    expect(applied).toHaveLength(1);
    expect(applied[0].free_product_id).toBe('prod-es-jeruk');
    expect(applied[0].discount_value).toBe(8000);
  });

  it('2. Pembelian belum memenuhi syarat tidak mendapat promo', () => {
    const promo = makePromo({ min_quantity: 3 });
    const applied = evaluatePromosForCart(
      [promo],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );

    expect(applied).toHaveLength(0);
  });

  it('3. Kategori hadiah tidak memiliki produk aktif tidak error dan tidak diterapkan', () => {
    const promo = makePromo({ reward_category_id: CAT_EMPTY });
    const applied = evaluatePromosForCart(
      [promo],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );

    expect(applied).toHaveLength(0);
  });

  it('4. Kuantitas produk ditambah/dikurangi mengikuti max_uses_per_order', () => {
    const promo = makePromo({ max_uses_per_order: 2 });
    const applied4 = evaluatePromosForCart(
      [promo],
      [{ product_id: 'prod-bakso-urat', quantity: 4 }],
      PRODUCTS,
      { orderType: 'dine_in', now: NOW }
    );
    expect(applied4[0].free_quantity).toBe(2);

    const applied6 = evaluatePromosForCart(
      [promo],
      [{ product_id: 'prod-bakso-urat', quantity: 6 }],
      PRODUCTS,
      { orderType: 'dine_in', now: NOW }
    );
    expect(applied6[0].free_quantity).toBe(2); // capped at max_uses_per_order = 2
  });

  it('5. Promo kedaluwarsa atau nonaktif tidak berlaku', () => {
    const expired = makePromo({ end_date: '2026-12-10T00:00:00.000Z' });
    const inactive = makePromo({ is_active: false });

    expect(getPromoStatus(expired, NOW)).toBe('Kedaluwarsa');
    expect(getPromoStatus(inactive, NOW)).toBe('Nonaktif');

    const applied = evaluatePromosForCart(
      [expired, inactive],
      [{ product_id: 'prod-bakso-urat', quantity: 5 }],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );
    expect(applied).toHaveLength(0);
  });

  it('6 & 7. Promo khusus Delivery tidak berlaku untuk Pickup dan sebaliknya', () => {
    const deliveryOnly = makePromo({ id: 'p-del', allowed_order_types: ['delivery'] });
    const pickupOnly = makePromo({ id: 'p-pick', allowed_order_types: ['pickup'] });

    const forPickup = evaluatePromosForCart(
      [deliveryOnly, pickupOnly],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      { orderType: 'pickup', now: NOW }
    );
    expect(forPickup.map((p) => p.promo_id)).toEqual(['p-pick']);

    const forDelivery = evaluatePromosForCart(
      [deliveryOnly, pickupOnly],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );
    expect(forDelivery.map((p) => p.promo_id)).toEqual(['p-del']);
  });

  it('8. Promo semua jenis pesanan berlaku untuk dine_in, pickup, dan delivery', () => {
    const allOrders = makePromo({ allowed_order_types: ['dine_in', 'pickup', 'delivery'] });
    for (const ot of ['dine_in', 'pickup', 'delivery'] as const) {
      const applied = evaluatePromosForCart(
        [allOrders],
        [{ product_id: 'prod-bakso-urat', quantity: 2 }],
        PRODUCTS,
        { orderType: ot, now: NOW }
      );
      expect(applied).toHaveLength(1);
    }
  });

  it('9. Diskon persentase pada kategori hadiah (Promo B: Beli 3 Makanan Diskon 50% Minuman)', () => {
    const promoB = makePromo({
      id: 'promo-b',
      name: 'Beli 3 Makanan Diskon 50% Minuman',
      trigger_category_ids: [CAT_MAKANAN],
      min_quantity: 3,
      reward_type: 'percentage_discount',
      reward_category_id: CAT_MINUMAN,
      discount_percentage: 50,
      allowed_order_types: ['pickup', 'dine_in'],
    });

    const applied = evaluatePromosForCart(
      [promoB],
      [
        { product_id: 'prod-mie-ayam', quantity: 3 },
        { product_id: 'prod-es-jeruk', quantity: 1 }, // 8000 -> 50% = 4000
      ],
      PRODUCTS,
      { orderType: 'pickup', now: NOW }
    );

    expect(applied).toHaveLength(1);
    expect(applied[0].reward_type).toBe('percentage_discount');
    expect(applied[0].discount_value).toBe(4000);
  });

  it('10. Dua promo memenuhi syarat bersamaan diurutkan berdasarkan prioritas', () => {
    const lowPrio = makePromo({ id: 'p-low', priority: 1, name: 'Low' });
    const highPrio = makePromo({ id: 'p-high', priority: 10, name: 'High' });

    const applied = evaluatePromosForCart(
      [lowPrio, highPrio],
      [{ product_id: 'prod-bakso-urat', quantity: 2 }],
      PRODUCTS,
      { orderType: 'delivery', now: NOW }
    );

    expect(applied.map((p) => p.promo_id)).toEqual(['p-high', 'p-low']);
  });

  it('11. Format preview aturan promo', () => {
    const text = formatPromoRulePreview(
      {
        trigger_category_ids: [CAT_BAKSO],
        min_quantity: 2,
        reward_type: 'free_product',
        reward_category_id: CAT_MINUMAN,
        free_quantity: 1,
        discount_percentage: null,
        discount_amount: null,
        allowed_order_types: ['delivery'],
      },
      { [CAT_BAKSO]: 'Bakso', [CAT_MINUMAN]: 'Minuman' }
    );

    expect(text).toBe(
      'Beli minimal 2 produk kategori Bakso, gratis 1 produk kategori Minuman. Berlaku khusus Delivery.'
    );
  });
});
