export type PromoType = 'buy_x_get_y' | 'min_purchase_free_product';

export type PromoStatus = 'Aktif' | 'Terjadwal' | 'Kedaluwarsa' | 'Nonaktif';

export interface PromoRecord {
  id: string;
  business_id: string;
  name: string;
  description: string | null;
  promo_type: PromoType;
  applies_to_all_products: boolean;
  qualifying_product_id: string | null;
  min_quantity: number;
  free_product_id: string;
  free_quantity: number;
  start_date: string;
  end_date: string;
  usage_limit: number | null;
  usage_count: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CartItemInput {
  product_id: string;
  quantity: number;
}

export interface ProductLookup {
  id: string;
  name: string;
  selling_price: number;
  is_active?: boolean;
}

export interface AppliedPromoPreview {
  promo_id: string;
  promo_name: string;
  free_product_id: string;
  free_product_name: string;
  free_quantity: number;
  discount_value: number;
}

export function getPromoStatus(promo: PromoRecord, now: Date = new Date()): PromoStatus {
  if (!promo.is_active) {
    return 'Nonaktif';
  }
  const start = new Date(promo.start_date);
  const end = new Date(promo.end_date);
  if (now < start) {
    return 'Terjadwal';
  }
  if (now > end) {
    return 'Kedaluwarsa';
  }
  if (promo.usage_limit !== null && promo.usage_count >= promo.usage_limit) {
    return 'Kedaluwarsa';
  }
  return 'Aktif';
}

export function evaluatePromosForCart(
  promos: PromoRecord[],
  cart: CartItemInput[],
  productsById: Record<string, ProductLookup>,
  now: Date = new Date()
): AppliedPromoPreview[] {
  if (cart.length === 0 || promos.length === 0) {
    return [];
  }

  // Sort to match backend: product-specific promos first, then all-product promos, then created_at ASC
  const sortedPromos = [...promos].sort((a, b) => {
    if (a.applies_to_all_products !== b.applies_to_all_products) {
      return a.applies_to_all_products ? 1 : -1;
    }
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });

  const appliedProductIds = new Set<string>();
  let appliedAllPromo = false;
  const results: AppliedPromoPreview[] = [];

  for (const promo of sortedPromos) {
    if (getPromoStatus(promo, now) !== 'Aktif') {
      continue;
    }

    let qualifyingQty = 0;
    if (promo.applies_to_all_products) {
      if (appliedAllPromo) continue;
      qualifyingQty = cart.reduce((sum, item) => sum + item.quantity, 0);
    } else {
      if (!promo.qualifying_product_id || appliedProductIds.has(promo.qualifying_product_id)) {
        continue;
      }
      qualifyingQty = cart
        .filter((item) => item.product_id === promo.qualifying_product_id)
        .reduce((sum, item) => sum + item.quantity, 0);
    }

    if (qualifyingQty < promo.min_quantity) {
      continue;
    }

    const freeQty =
      promo.promo_type === 'buy_x_get_y'
        ? Math.floor(qualifyingQty / promo.min_quantity) * promo.free_quantity
        : promo.free_quantity;

    if (freeQty <= 0) {
      continue;
    }

    const freeProduct = productsById[promo.free_product_id];
    if (!freeProduct || freeProduct.is_active === false) {
      continue;
    }

    results.push({
      promo_id: promo.id,
      promo_name: promo.name,
      free_product_id: freeProduct.id,
      free_product_name: freeProduct.name,
      free_quantity: freeQty,
      discount_value: Math.round(freeProduct.selling_price * freeQty * 100) / 100,
    });

    if (promo.applies_to_all_products) {
      appliedAllPromo = true;
    } else if (promo.qualifying_product_id) {
      appliedProductIds.add(promo.qualifying_product_id);
    }
  }

  return results;
}
