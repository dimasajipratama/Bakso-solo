import { describe, expect, it } from 'vitest';
import {
  evaluatePromosForCart,
  getPromoStatus,
  type ProductLookup,
  type PromoRecord,
} from '../src/features/promos/promoUtils';

const productsById: Record<string, ProductLookup> = {
  bakso: { id: 'bakso', name: 'Bakso Urat', selling_price: 20000, is_active: true },
  esTeh: { id: 'esTeh', name: 'Es Teh Manis', selling_price: 5000, is_active: true },
};

function makePromo(overrides: Partial<PromoRecord> = {}): PromoRecord {
  return {
    id: 'promo-1',
    business_id: 'biz-1',
    name: 'Beli 3 Bakso Gratis 1',
    description: null,
    promo_type: 'buy_x_get_y',
    applies_to_all_products: false,
    qualifying_product_id: 'bakso',
    min_quantity: 3,
    free_product_id: 'bakso',
    free_quantity: 1,
    start_date: '2026-01-01T00:00:00.000Z',
    end_date: '2026-12-31T23:59:59.999Z',
    usage_limit: null,
    usage_count: 0,
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Promo status & evaluation', () => {
  it('returns Aktif, Terjadwal, Kedaluwarsa, and Nonaktif correctly', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    expect(getPromoStatus(makePromo(), now)).toBe('Aktif');
    expect(getPromoStatus(makePromo({ is_active: false }), now)).toBe('Nonaktif');
    expect(
      getPromoStatus(makePromo({ start_date: '2026-07-01T00:00:00.000Z' }), now)
    ).toBe('Terjadwal');
    expect(
      getPromoStatus(makePromo({ end_date: '2026-05-01T00:00:00.000Z' }), now)
    ).toBe('Kedaluwarsa');
    expect(getPromoStatus(makePromo({ usage_limit: 5, usage_count: 5 }), now)).toBe(
      'Kedaluwarsa'
    );
  });

  it('applies Beli 3 Gratis 1 when quantity >= 3 and scales multiples', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    const promo = makePromo();

    expect(
      evaluatePromosForCart([promo], [{ product_id: 'bakso', quantity: 2 }], productsById, now)
    ).toEqual([]);

    const applied3 = evaluatePromosForCart(
      [promo],
      [{ product_id: 'bakso', quantity: 3 }],
      productsById,
      now
    );
    expect(applied3).toHaveLength(1);
    expect(applied3[0].free_quantity).toBe(1);
    expect(applied3[0].discount_value).toBe(20000);

    const applied6 = evaluatePromosForCart(
      [promo],
      [{ product_id: 'bakso', quantity: 6 }],
      productsById,
      now
    );
    expect(applied6[0].free_quantity).toBe(2);
  });

  it('applies min_purchase_free_product for all products once per order', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    const promo = makePromo({
      id: 'promo-all',
      name: 'Beli 5 Gratis Es Teh',
      promo_type: 'min_purchase_free_product',
      applies_to_all_products: true,
      qualifying_product_id: null,
      min_quantity: 5,
      free_product_id: 'esTeh',
      free_quantity: 1,
    });

    const applied = evaluatePromosForCart(
      [promo],
      [
        { product_id: 'bakso', quantity: 3 },
        { product_id: 'esTeh', quantity: 2 },
      ],
      productsById,
      now
    );
    expect(applied).toHaveLength(1);
    expect(applied[0].free_product_id).toBe('esTeh');
    expect(applied[0].free_quantity).toBe(1);
    expect(applied[0].discount_value).toBe(5000);
  });

  it('prevents double promo on the same qualifying product', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    const promo1 = makePromo({ id: 'p1', name: 'Promo 1' });
    const promo2 = makePromo({ id: 'p2', name: 'Promo 2' });

    const applied = evaluatePromosForCart(
      [promo1, promo2],
      [{ product_id: 'bakso', quantity: 3 }],
      productsById,
      now
    );
    expect(applied).toHaveLength(1);
    expect(applied[0].promo_id).toBe('p1');
  });
});
