import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ArrowLeft, Minus, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, generateIdempotencyKey } from '@/lib/format';
import type { OrderType, Product, ProductCategory } from '@/types/database';
import { Button, Card, PageHeader } from '@/components/ui';
import { evaluatePromosForCart, type PromoRecord } from '@/features/promos/promoUtils';

interface CartItem {
  product: Product;
  quantity: number;
}

export function NewOrderPage() {
  const { businessId } = useAuth();
  const navigate = useNavigate();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFreeProducts, setSelectedFreeProducts] = useState<Record<string, string>>({});

  const { data: products, isLoading } = useQuery({
    queryKey: ['active-products', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('*, product_categories(name)')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return data as Product[];
    },
  });

  const { data: categories } = useQuery({
    queryKey: ['active-product-categories', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('product_categories')
        .select('id, name')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('sort_order')
        .order('name');
      if (error) throw error;
      return data as Pick<ProductCategory, 'id' | 'name'>[];
    },
  });

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (products ?? []).filter((p) => {
      const matchesCategory =
        selectedCategoryId === 'all' || p.category_id === selectedCategoryId;
      const matchesSearch =
        !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategoryId, searchQuery]);

  const { data: activePromos = [] } = useQuery({
    queryKey: ['active-promos', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('promos')
        .select('*')
        .eq('business_id', businessId!)
        .eq('is_active', true);
      if (error) throw error;
      return (data ?? []) as PromoRecord[];
    },
  });

  const productsById = (products ?? []).reduce<Record<string, Product>>((acc, p) => {
    acc[p.id] = p;
    return acc;
  }, {});

  const appliedPromos = evaluatePromosForCart(
    activePromos,
    cart.map((c) => ({ product_id: c.product.id, quantity: c.quantity })),
    productsById,
    { orderType, selectedFreeProducts }
  );

  const addToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.product.id === productId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const total = cart.reduce((sum, item) => sum + item.product.selling_price * item.quantity, 0);
  const discountTotal = appliedPromos
    .filter((ap) => ap.reward_type !== 'free_product')
    .reduce((sum, ap) => sum + ap.discount_value, 0);
  const finalTotal = Math.max(0, total - discountTotal);

  const createOrderMutation = useMutation({
    mutationFn: async () => {
      if (orderType === 'delivery' && !address.trim()) {
        throw new Error('Alamat wajib diisi untuk pesanan delivery.');
      }
      const { data, error } = await supabase.rpc('create_order_atomic', {
        p_business_id: businessId,
        p_customer_id: null,
        p_items: cart.map((i) => ({ product_id: i.product.id, quantity: i.quantity })),
        p_notes: notes || null,
        p_idempotency_key: generateIdempotencyKey('ORD'),
        p_order_type: orderType,
        p_address: address.trim() || null,
        p_selected_free_items: appliedPromos
          .filter((ap) => ap.reward_type === 'free_product' && ap.free_product_id)
          .map((ap) => ({ promo_id: ap.promo_id, product_id: ap.free_product_id })),
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      navigate('/orders');
    },
    onError: (err) => setErrorMsg((err as Error).message),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Buat Pesanan Baru"
        description="Pilih menu untuk ditambahkan ke keranjang pesanan"
        actions={
          <Button variant="secondary" onClick={() => navigate('/orders')}>
            <ArrowLeft className="h-4 w-4" />
            Kembali
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {/* Search & Category Tabs */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#96918A]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari menu..."
                className="min-h-[44px] w-full rounded-md border border-[#E9E6E0] bg-white py-2 pl-9 pr-3 text-[16px] text-[#242424] focus:border-[#A74738] focus:outline-none sm:min-h-0 sm:text-[13px]"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors sm:min-h-0 ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#A74738] text-white'
                    : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F7F6F2] hover:text-[#242424]'
                }`}
              >
                Semua
              </button>
              {(categories ?? []).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors sm:min-h-0 ${
                    selectedCategoryId === cat.id
                      ? 'bg-[#A74738] text-white'
                      : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F7F6F2] hover:text-[#242424]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="text-[13px] text-[#77736D]">Memuat menu...</div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-lg border border-[#E9E6E0] bg-white p-6 text-center text-[13px] text-[#96918A]">
              Tidak ada menu yang cocok.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {filteredProducts.map((p) => {
                const inCartQty = cart.find((c) => c.product.id === p.id)?.quantity ?? 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p)}
                    className={`relative flex flex-col items-start rounded-lg border p-3.5 text-left transition-all duration-150 hover:border-[#A74738] hover:bg-[#FAF1EF]/40 ${
                      inCartQty > 0
                        ? 'border-[#A74738]/60 bg-[#FAF1EF]/30'
                        : 'border-[#E9E6E0] bg-white'
                    }`}
                  >
                    {inCartQty > 0 && (
                      <span
                        key={inCartQty}
                        className="animate-ui-pop absolute right-2.5 top-2.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#A74738] px-1.5 text-[11px] font-semibold text-white tabular-nums"
                      >
                        {inCartQty}
                      </span>
                    )}
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#96918A]">
                      {p.product_categories?.name ?? 'Menu'}
                    </span>
                    <span className="mt-1 pr-6 text-[13px] font-semibold text-[#242424]">
                      {p.name}
                    </span>
                    <span className="mt-2 text-[13px] font-semibold text-[#A74738] tabular-nums">
                      {formatIDR(p.selling_price)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Card className="flex h-fit flex-col justify-between space-y-4 p-4">
          <div>
            <h2 className="text-[14px] font-semibold text-[#242424]">Ringkasan Pesanan</h2>
            {errorMsg && (
              <div className="mt-2.5 rounded-md border border-[#F3D0D0] bg-[#FDF1F1] p-2.5 text-xs text-[#A32D2C]">
                {errorMsg}
              </div>
            )}
            <div className="mt-3 divide-y divide-[#E9E6E0]">
              {cart.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#96918A]">
                  Belum ada item dipilih.
                </p>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-[13px] font-medium text-[#242424]">
                        {item.product.name}
                      </div>
                      <div className="text-xs text-[#77736D] tabular-nums">
                        {formatIDR(item.product.selling_price)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, -1)}
                        aria-label={`Kurangi ${item.product.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded border border-[#E9E6E0] text-[#77736D] hover:bg-[#F1EFEA] sm:h-6 sm:w-6"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span
                        key={item.quantity}
                        className="animate-ui-pop w-6 text-center text-xs font-semibold tabular-nums"
                      >
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, 1)}
                        aria-label={`Tambah ${item.product.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded border border-[#E9E6E0] text-[#77736D] hover:bg-[#F1EFEA] sm:h-6 sm:w-6"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, -item.quantity)}
                        aria-label={`Hapus ${item.product.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded text-[#A32D2C] hover:bg-[#FDF1F1] sm:h-6 sm:w-6"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {appliedPromos.length > 0 && (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <Tag className="h-3.5 w-3.5" />
                  Promo Diterapkan Otomatis
                </div>
                {appliedPromos.map((ap) => (
                  <div key={ap.promo_id} className="space-y-1 text-xs text-emerald-900">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-semibold">{ap.promo_name}</span>
                        <span className="ml-1.5 text-[11px] text-emerald-700">
                          ({ap.qualifying_summary})
                        </span>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {ap.reward_type === 'free_product'
                          ? `Rp 0 (Hemat ${formatIDR(ap.discount_value)})`
                          : `-${formatIDR(ap.discount_value)}`}
                      </span>
                    </div>
                    {ap.reward_type === 'free_product' && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-emerald-800">
                          Hadiah (+{ap.free_quantity}x):
                        </span>
                        {ap.eligible_free_products.length > 1 ? (
                          <select
                            value={ap.free_product_id ?? ''}
                            onChange={(e) =>
                              setSelectedFreeProducts((prev) => ({
                                ...prev,
                                [ap.promo_id]: e.target.value,
                              }))
                            }
                            className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] text-emerald-900"
                          >
                            {ap.eligible_free_products.map((fp) => (
                              <option key={fp.id} value={fp.id}>
                                {fp.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <strong>{ap.free_product_name}</strong>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-[#E9E6E0] pt-3">
            <div>
              <label
                htmlFor="order-type"
                className="mb-1 block text-xs font-medium text-[#242424]"
              >
                Jenis Pesanan
              </label>
              <select
                id="order-type"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as OrderType)}
                className="w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
              >
                <option value="dine_in">Dine-in</option>
                <option value="pickup">Pickup</option>
                <option value="delivery">Delivery</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="order-address"
                className="mb-1 block text-xs font-medium text-[#242424]"
              >
                Alamat{' '}
                {orderType === 'delivery' ? (
                  <span className="text-[#A32D2C]">*</span>
                ) : (
                  <span className="text-[#96918A]">(opsional)</span>
                )}
              </label>
              <textarea
                id="order-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Masukkan alamat pelanggan..."
                rows={2}
                required={orderType === 'delivery'}
                className="w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] placeholder:text-[#96918A] focus:border-[#A74738] focus:outline-none"
              />
            </div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan pesanan (opsional)..."
              rows={2}
              className="w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] placeholder:text-[#96918A] focus:border-[#A74738] focus:outline-none"
            />
            {discountTotal > 0 && (
              <div className="space-y-1 text-xs text-[#6B6760]">
                <div className="flex items-center justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatIDR(total)}</span>
                </div>
                <div className="flex items-center justify-between text-emerald-700">
                  <span>Diskon Promo</span>
                  <span className="tabular-nums">-{formatIDR(discountTotal)}</span>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between text-[15px] font-semibold text-[#242424]">
              <span>Total</span>
              <span className="tabular-nums">{formatIDR(finalTotal)}</span>
            </div>
            <Button
              onClick={() => createOrderMutation.mutate()}
              disabled={
                cart.length === 0 ||
                createOrderMutation.isPending ||
                (orderType === 'delivery' && !address.trim())
              }
              className="w-full py-2.5"
            >
              {createOrderMutation.isPending ? 'Menyimpan...' : 'Simpan Pesanan'}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
