import type { OrderType } from '@/types/database';

export type PromoType = 'buy_x_get_y' | 'min_purchase_free_product';
export type TriggerMatchMode = 'combined' | 'any_single';
export type RewardType = 'free_product' | 'percentage_discount' | 'fixed_discount';
export type DiscountScope = 'all_items' | 'limited_items';

export type PromoStatus = 'Aktif' | 'Terjadwal' | 'Kedaluwarsa' | 'Nonaktif';

export interface PromoRecord {
  id: string;
  business_id: string;
  name: string;
  description: string | null;
  promo_type: PromoType;
  applies_to_all_products: boolean;
  qualifying_product_id: string | null;
  trigger_category_ids: string[];
  trigger_match_mode: TriggerMatchMode;
  min_quantity: number;
  reward_type: RewardType;
  reward_category_id: string | null;
  free_product_id: string | null;
  free_quantity: number;
  discount_percentage: number | null;
  discount_amount: number | null;
  discount_scope: DiscountScope;
  discount_max_items: number | null;
  allowed_order_types: OrderType[];
  max_uses_per_order: number;
  priority: number;
  min_order_amount: number | null;
  max_discount_amount: number | null;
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
  category_id?: string | null;
  is_active?: boolean;
}

export interface AppliedPromoPreview {
  promo_id: string;
  promo_name: string;
  reward_type: RewardType;
  free_product_id: string | null;
  free_product_name: string | null;
  free_quantity: number;
  eligible_free_products: ProductLookup[];
  discount_value: number;
  qualifying_summary: string;
}

export interface EvaluatePromosOptions {
  orderType?: OrderType;
  selectedFreeProducts?: Record<string, string>; // promo_id -> product_id
  now?: Date;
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
  optionsOrNow: EvaluatePromosOptions | Date = {}
): AppliedPromoPreview[] {
  if (cart.length === 0 || promos.length === 0) {
    return [];
  }

  const options: EvaluatePromosOptions =
    optionsOrNow instanceof Date ? { now: optionsOrNow } : optionsOrNow;
  const now = options.now ?? new Date();
  const orderType = options.orderType;
  const selectedFreeProducts = options.selectedFreeProducts ?? {};

  const subtotal = cart.reduce((sum, item) => {
    const p = productsById[item.product_id];
    return sum + (p ? p.selling_price * item.quantity : 0);
  }, 0);

  // Sort by priority DESC, then created_at ASC
  const sortedPromos = [...promos].sort((a, b) => {
    const prioDiff = (b.priority ?? 0) - (a.priority ?? 0);
    if (prioDiff !== 0) return prioDiff;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });

  const allProducts = Object.values(productsById).filter((p) => p.is_active !== false);
  const results: AppliedPromoPreview[] = [];
  let totalDiscountApplied = 0;

  for (const promo of sortedPromos) {
    if (getPromoStatus(promo, now) !== 'Aktif') {
      continue;
    }

    // Order type check
    const allowedTypes = promo.allowed_order_types?.length
      ? promo.allowed_order_types
      : (['dine_in', 'pickup', 'delivery'] as OrderType[]);
    if (orderType && !allowedTypes.includes(orderType)) {
      continue;
    }

    // Minimum order amount check
    if (promo.min_order_amount !== null && promo.min_order_amount !== undefined && subtotal < promo.min_order_amount) {
      continue;
    }

    // Qualifying quantity calculation
    let qualifyingQty = 0;
    const triggerCats = promo.trigger_category_ids ?? [];

    if (triggerCats.length > 0) {
      if (promo.trigger_match_mode === 'any_single') {
        const perCat: Record<string, number> = {};
        for (const item of cart) {
          const p = productsById[item.product_id];
          if (p?.category_id && triggerCats.includes(p.category_id)) {
            perCat[p.category_id] = (perCat[p.category_id] ?? 0) + item.quantity;
          }
        }
        qualifyingQty = Math.max(0, ...Object.values(perCat));
      } else {
        qualifyingQty = cart.reduce((sum, item) => {
          const p = productsById[item.product_id];
          if (p?.category_id && triggerCats.includes(p.category_id)) {
            return sum + item.quantity;
          }
          return sum;
        }, 0);
      }
    } else if (promo.applies_to_all_products) {
      qualifyingQty = cart.reduce((sum, item) => sum + item.quantity, 0);
    } else if (promo.qualifying_product_id) {
      qualifyingQty = cart
        .filter((item) => item.product_id === promo.qualifying_product_id)
        .reduce((sum, item) => sum + item.quantity, 0);
    }

    if (qualifyingQty < promo.min_quantity) {
      continue;
    }

    const maxUses = Math.max(1, promo.max_uses_per_order ?? 1);
    const applications =
      promo.promo_type === 'buy_x_get_y'
        ? Math.min(Math.floor(qualifyingQty / promo.min_quantity), maxUses)
        : 1;

    if (applications <= 0) {
      continue;
    }

    const rewardType: RewardType = promo.reward_type ?? 'free_product';

    if (rewardType === 'free_product') {
      const freeQty = applications * promo.free_quantity;
      if (freeQty <= 0) continue;

      let eligibleProducts: ProductLookup[] = [];
      if (promo.reward_category_id) {
        eligibleProducts = allProducts
          .filter((p) => p.category_id === promo.reward_category_id)
          .sort((a, b) => a.selling_price - b.selling_price || a.name.localeCompare(b.name));
      } else if (promo.free_product_id && productsById[promo.free_product_id]) {
        const fp = productsById[promo.free_product_id];
        if (fp.is_active !== false) {
          eligibleProducts = [fp];
        }
      }

      if (eligibleProducts.length === 0) {
        continue;
      }

      const selectedId = selectedFreeProducts[promo.id];
      const chosenProduct =
        eligibleProducts.find((p) => p.id === selectedId) ?? eligibleProducts[0];

      results.push({
        promo_id: promo.id,
        promo_name: promo.name,
        reward_type: 'free_product',
        free_product_id: chosenProduct.id,
        free_product_name: chosenProduct.name,
        free_quantity: freeQty,
        eligible_free_products: eligibleProducts,
        discount_value: Math.round(chosenProduct.selling_price * freeQty * 100) / 100,
        qualifying_summary: `Memenuhi syarat (${qualifyingQty}/${promo.min_quantity} item)`,
      });
    } else {
      // percentage_discount or fixed_discount
      const rewardItems = cart
        .map((item) => ({
          item,
          product: productsById[item.product_id],
        }))
        .filter(
          (entry): entry is { item: CartItemInput; product: ProductLookup } =>
            Boolean(entry.product) &&
            (!promo.reward_category_id || entry.product.category_id === promo.reward_category_id)
        )
        .sort((a, b) => a.product.selling_price - b.product.selling_price);

      if (rewardItems.length === 0) {
        continue;
      }

      let remainingItems =
        promo.discount_scope === 'limited_items' && promo.discount_max_items
          ? promo.discount_max_items * applications
          : Number.POSITIVE_INFINITY;

      let promoDiscount = 0;
      for (const { item, product } of rewardItems) {
        if (remainingItems <= 0) break;
        const qtyToDiscount = Math.min(item.quantity, remainingItems);
        if (rewardType === 'percentage_discount') {
          const pct = promo.discount_percentage ?? 0;
          promoDiscount += Math.round(product.selling_price * qtyToDiscount * (pct / 100) * 100) / 100;
        } else {
          const fixed = promo.discount_amount ?? 0;
          promoDiscount += Math.min(
            Math.round(product.selling_price * qtyToDiscount * 100) / 100,
            fixed
          );
        }
        remainingItems -= qtyToDiscount;
      }

      if (promo.max_discount_amount !== null && promo.max_discount_amount !== undefined) {
        promoDiscount = Math.min(promoDiscount, promo.max_discount_amount);
      }

      promoDiscount = Math.min(promoDiscount, Math.max(0, subtotal - totalDiscountApplied));
      if (promoDiscount <= 0) {
        continue;
      }

      totalDiscountApplied += promoDiscount;
      results.push({
        promo_id: promo.id,
        promo_name: promo.name,
        reward_type: rewardType,
        free_product_id: null,
        free_product_name: null,
        free_quantity: 0,
        eligible_free_products: [],
        discount_value: Math.round(promoDiscount * 100) / 100,
        qualifying_summary: `Memenuhi syarat (${qualifyingQty}/${promo.min_quantity} item)`,
      });
    }
  }

  return results;
}

const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  dine_in: 'Dine-in',
  pickup: 'Pickup',
  delivery: 'Delivery',
};

export function formatOrderTypesLabel(orderTypes: OrderType[] | undefined): string {
  if (!orderTypes || orderTypes.length === 0 || orderTypes.length === 3) {
    return 'Semua jenis pesanan';
  }
  return orderTypes.map((t) => ORDER_TYPE_LABELS[t] ?? t).join(', ');
}

export function formatPromoRulePreview(
  input: {
    trigger_category_ids: string[];
    min_quantity: number;
    reward_type: RewardType;
    reward_category_id: string | null;
    free_quantity: number;
    discount_percentage: number | null;
    discount_amount: number | null;
    allowed_order_types: OrderType[];
  },
  categoriesById: Record<string, string>
): string {
  const triggerNames =
    input.trigger_category_ids.length > 0
      ? input.trigger_category_ids.map((id) => categoriesById[id] ?? 'Kategori').join(' / ')
      : 'Semua produk';

  const rewardCatName = input.reward_category_id
    ? categoriesById[input.reward_category_id] ?? 'Kategori'
    : 'produk pilihan';

  let rewardPart = '';
  if (input.reward_type === 'free_product') {
    rewardPart = `gratis ${input.free_quantity} produk kategori ${rewardCatName}`;
  } else if (input.reward_type === 'percentage_discount') {
    rewardPart = `diskon ${input.discount_percentage ?? 0}% untuk kategori ${rewardCatName}`;
  } else {
    rewardPart = `potongan Rp${(input.discount_amount ?? 0).toLocaleString('id-ID')} untuk kategori ${rewardCatName}`;
  }

  const orderScope =
    input.allowed_order_types.length === 3
      ? 'Berlaku untuk semua jenis pesanan.'
      : `Berlaku khusus ${input.allowed_order_types.map((t) => ORDER_TYPE_LABELS[t]).join(' & ')}.`;

  return `Beli minimal ${input.min_quantity} produk kategori ${triggerNames}, ${rewardPart}. ${orderScope}`;
}
