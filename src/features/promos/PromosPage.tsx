import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, Power, Tag } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import type { OrderType, ProductCategory } from '../../types/database';
import { PageHeader, Card, Badge, Button, Modal, EmptyState } from '../../components/ui';
import {
  formatOrderTypesLabel,
  formatPromoRulePreview,
  getPromoStatus,
  type DiscountScope,
  type PromoRecord,
  type PromoStatus,
  type PromoType,
  type RewardType,
  type TriggerMatchMode,
} from './promoUtils';

interface PromoFormState {
  name: string;
  description: string;
  promo_type: PromoType;
  trigger_category_ids: string[];
  trigger_match_mode: TriggerMatchMode;
  min_quantity: number;
  reward_type: RewardType;
  reward_category_id: string;
  free_quantity: number;
  discount_percentage: string;
  discount_amount: string;
  discount_scope: DiscountScope;
  discount_max_items: string;
  allowed_order_types: OrderType[];
  max_uses_per_order: number;
  priority: number;
  min_order_amount: string;
  max_discount_amount: string;
  start_date: string;
  end_date: string;
  usage_limit: string;
  is_active: boolean;
}

const ALL_ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: 'dine_in', label: 'Dine-in' },
  { value: 'pickup', label: 'Pickup' },
  { value: 'delivery', label: 'Delivery' },
];

function toDateTimeLocalValue(isoString: string): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDefaultFormState(): PromoFormState {
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    name: '',
    description: '',
    promo_type: 'buy_x_get_y',
    trigger_category_ids: [],
    trigger_match_mode: 'combined',
    min_quantity: 2,
    reward_type: 'free_product',
    reward_category_id: '',
    free_quantity: 1,
    discount_percentage: '50',
    discount_amount: '10000',
    discount_scope: 'all_items',
    discount_max_items: '1',
    allowed_order_types: ['dine_in', 'pickup', 'delivery'],
    max_uses_per_order: 1,
    priority: 0,
    min_order_amount: '',
    max_discount_amount: '',
    start_date: toDateTimeLocalValue(now.toISOString()),
    end_date: toDateTimeLocalValue(nextMonth.toISOString()),
    usage_limit: '',
    is_active: true,
  };
}

const STATUS_BADGE_VARIANT: Record<PromoStatus, 'success' | 'info' | 'warning' | 'neutral'> = {
  Aktif: 'success',
  Terjadwal: 'info',
  Kedaluwarsa: 'warning',
  Nonaktif: 'neutral',
};

export function PromosPage() {
  const { businessId, role, user } = useAuth();
  const queryClient = useQueryClient();
  const isOwner = role === 'owner';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromoRecord | null>(null);
  const [form, setForm] = useState<PromoFormState>(getDefaultFormState);
  const [formError, setFormError] = useState<string | null>(null);

  const { data: promos = [], isLoading: loadingPromos } = useQuery({
    queryKey: ['promos', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('promos')
        .select('*')
        .eq('business_id', businessId!)
        .order('priority', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PromoRecord[];
    },
  });

  const { data: categories = [] } = useQuery({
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
      return (data ?? []) as Pick<ProductCategory, 'id' | 'name'>[];
    },
  });

  const categoriesById = useMemo(
    () =>
      categories.reduce<Record<string, string>>((acc, c) => {
        acc[c.id] = c.name;
        return acc;
      }, {}),
    [categories]
  );

  const openCreateModal = () => {
    setEditingPromo(null);
    setForm(getDefaultFormState());
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (promo: PromoRecord) => {
    setEditingPromo(promo);
    setForm({
      name: promo.name,
      description: promo.description ?? '',
      promo_type: promo.promo_type,
      trigger_category_ids: promo.trigger_category_ids ?? [],
      trigger_match_mode: promo.trigger_match_mode ?? 'combined',
      min_quantity: promo.min_quantity,
      reward_type: promo.reward_type ?? 'free_product',
      reward_category_id: promo.reward_category_id ?? '',
      free_quantity: promo.free_quantity ?? 1,
      discount_percentage: promo.discount_percentage ? String(promo.discount_percentage) : '50',
      discount_amount: promo.discount_amount ? String(promo.discount_amount) : '10000',
      discount_scope: promo.discount_scope ?? 'all_items',
      discount_max_items: promo.discount_max_items ? String(promo.discount_max_items) : '1',
      allowed_order_types: promo.allowed_order_types?.length
        ? promo.allowed_order_types
        : ['dine_in', 'pickup', 'delivery'],
      max_uses_per_order: promo.max_uses_per_order ?? 1,
      priority: promo.priority ?? 0,
      min_order_amount: promo.min_order_amount ? String(promo.min_order_amount) : '',
      max_discount_amount: promo.max_discount_amount ? String(promo.max_discount_amount) : '',
      start_date: toDateTimeLocalValue(promo.start_date),
      end_date: toDateTimeLocalValue(promo.end_date),
      usage_limit: promo.usage_limit ? String(promo.usage_limit) : '',
      is_active: promo.is_active,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!businessId || !user) throw new Error('Sesi tidak valid.');
      if (!form.name.trim()) throw new Error('Nama promo wajib diisi.');
      if (form.trigger_category_ids.length === 0) {
        throw new Error('Pilih minimal satu kategori pemicu.');
      }
      if (!form.reward_category_id) {
        throw new Error('Pilih kategori hadiah/sasaran diskon.');
      }
      if (form.allowed_order_types.length === 0) {
        throw new Error('Pilih minimal satu jenis pesanan.');
      }
      if (!form.start_date || !form.end_date) {
        throw new Error('Tanggal dan jam mulai/berakhir wajib diisi.');
      }
      const startIso = new Date(form.start_date).toISOString();
      const endIso = new Date(form.end_date).toISOString();
      if (new Date(endIso) < new Date(startIso)) {
        throw new Error('Waktu berakhir tidak boleh lebih awal dari waktu mulai.');
      }

      const payload = {
        business_id: businessId,
        name: form.name.trim(),
        description: form.description.trim() || null,
        promo_type: form.promo_type,
        applies_to_all_products: true,
        qualifying_product_id: null,
        trigger_category_ids: form.trigger_category_ids,
        trigger_match_mode: form.trigger_match_mode,
        min_quantity: Math.max(1, Number(form.min_quantity) || 1),
        reward_type: form.reward_type,
        reward_category_id: form.reward_category_id,
        free_product_id: null,
        free_quantity: form.reward_type === 'free_product' ? Math.max(1, Number(form.free_quantity) || 1) : 1,
        discount_percentage:
          form.reward_type === 'percentage_discount' ? Number(form.discount_percentage) || 0 : null,
        discount_amount:
          form.reward_type === 'fixed_discount' ? Number(form.discount_amount) || 0 : null,
        discount_scope: form.discount_scope,
        discount_max_items:
          form.discount_scope === 'limited_items' ? Math.max(1, Number(form.discount_max_items) || 1) : null,
        allowed_order_types: form.allowed_order_types,
        max_uses_per_order: Math.max(1, Number(form.max_uses_per_order) || 1),
        priority: Number(form.priority) || 0,
        min_order_amount: form.min_order_amount ? Number(form.min_order_amount) : null,
        max_discount_amount: form.max_discount_amount ? Number(form.max_discount_amount) : null,
        start_date: startIso,
        end_date: endIso,
        usage_limit: form.usage_limit ? Number(form.usage_limit) : null,
        is_active: form.is_active,
        updated_by: user.id,
      };

      if (editingPromo) {
        const { error } = await supabase
          .from('promos')
          .update(payload)
          .eq('id', editingPromo.id)
          .eq('business_id', businessId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('promos')
          .insert({ ...payload, created_by: user.id });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promos', businessId] });
      queryClient.invalidateQueries({ queryKey: ['active-promos', businessId] });
      setIsModalOpen(false);
    },
    onError: (err) => setFormError((err as Error).message),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (promo: PromoRecord) => {
      const { error } = await supabase
        .from('promos')
        .update({ is_active: !promo.is_active, updated_by: user?.id ?? null })
        .eq('id', promo.id)
        .eq('business_id', businessId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promos', businessId] });
      queryClient.invalidateQueries({ queryKey: ['active-promos', businessId] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (promoId: string) => {
      const { error } = await supabase
        .from('promos')
        .delete()
        .eq('id', promoId)
        .eq('business_id', businessId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promos', businessId] });
      queryClient.invalidateQueries({ queryKey: ['active-promos', businessId] });
    },
  });

  const toggleTriggerCategory = (catId: string) => {
    setForm((prev) => ({
      ...prev,
      trigger_category_ids: prev.trigger_category_ids.includes(catId)
        ? prev.trigger_category_ids.filter((id) => id !== catId)
        : [...prev.trigger_category_ids, catId],
    }));
  };

  const toggleOrderType = (ot: OrderType) => {
    setForm((prev) => ({
      ...prev,
      allowed_order_types: prev.allowed_order_types.includes(ot)
        ? prev.allowed_order_types.filter((t) => t !== ot)
        : [...prev.allowed_order_types, ot],
    }));
  };

  const previewText = formatPromoRulePreview(
    {
      trigger_category_ids: form.trigger_category_ids,
      min_quantity: form.min_quantity,
      reward_type: form.reward_type,
      reward_category_id: form.reward_category_id || null,
      free_quantity: form.free_quantity,
      discount_percentage: Number(form.discount_percentage) || 0,
      discount_amount: Number(form.discount_amount) || 0,
      allowed_order_types: form.allowed_order_types,
    },
    categoriesById
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Promo"
        description="Kelola promo berbasis kategori produk, jenis hadiah, dan cakupan pesanan"
        actions={
          isOwner ? (
            <Button onClick={openCreateModal}>
              <Plus className="w-4 h-4 mr-2" />
              Buat Promo
            </Button>
          ) : undefined
        }
      />

      <Card>
        {loadingPromos ? (
          <div className="p-8 text-center text-[13px] text-[#77736D]">Memuat data promo...</div>
        ) : promos.length === 0 ? (
          <EmptyState
            icon={Tag}
            title="Belum ada promo"
            description="Buat promo pertama untuk menarik lebih banyak pesanan."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2]/80 text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-3">Nama Promo</th>
                  <th className="px-4 py-3">Kategori Pemicu</th>
                  <th className="px-4 py-3">Min. Beli</th>
                  <th className="px-4 py-3">Hadiah / Diskon</th>
                  <th className="px-4 py-3">Cakupan Pesanan</th>
                  <th className="px-4 py-3">Periode</th>
                  <th className="px-4 py-3">Status</th>
                  {isOwner && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {promos.map((promo) => {
                  const status = getPromoStatus(promo);
                  const triggerNames =
                    promo.trigger_category_ids?.length > 0
                      ? promo.trigger_category_ids.map((id) => categoriesById[id] ?? 'Kategori').join(', ')
                      : promo.applies_to_all_products
                      ? 'Semua Produk'
                      : 'Produk Tertentu';

                  const rewardCat = promo.reward_category_id
                    ? categoriesById[promo.reward_category_id] ?? 'Kategori'
                    : '-';

                  const rewardLabel =
                    promo.reward_type === 'percentage_discount'
                      ? `Diskon ${promo.discount_percentage ?? 0}% (${rewardCat})`
                      : promo.reward_type === 'fixed_discount'
                      ? `Potongan Rp${(promo.discount_amount ?? 0).toLocaleString('id-ID')} (${rewardCat})`
                      : `Gratis ${promo.free_quantity}x (${rewardCat})`;

                  return (
                    <tr key={promo.id} className="transition-colors hover:bg-[#F7F6F2]/60">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#242424]">{promo.name}</div>
                        {promo.description && (
                          <div className="text-xs text-[#77736D]">{promo.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#242424]">{triggerNames}</td>
                      <td className="px-4 py-3 text-[#242424] tabular-nums">{promo.min_quantity} item</td>
                      <td className="px-4 py-3 text-[#242424]">{rewardLabel}</td>
                      <td className="px-4 py-3 text-[#77736D]">
                        {formatOrderTypesLabel(promo.allowed_order_types)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#77736D] tabular-nums">
                        <div>{new Date(promo.start_date).toLocaleString('id-ID')}</div>
                        <div>s/d {new Date(promo.end_date).toLocaleString('id-ID')}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={STATUS_BADGE_VARIANT[status]}>{status}</Badge>
                      </td>
                      {isOwner && (
                        <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => toggleActiveMutation.mutate(promo)}
                            title={promo.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          >
                            <Power className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(promo)}
                            title="Ubah"
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (confirm(`Hapus promo "${promo.name}"?`)) {
                                deleteMutation.mutate(promo.id);
                              }
                            }}
                            title="Hapus"
                          >
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingPromo ? 'Ubah Promo' : 'Buat Promo Baru'}
      >
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {formError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {formError}
            </div>
          )}

          {/* Informasi Promo */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">Informasi Promo</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Promo</label>
              <input
                type="text"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Contoh: Beli 2 Bakso Gratis 1 Minuman"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Deskripsi (Opsional)
              </label>
              <input
                type="text"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mulai Berlaku
                </label>
                <input
                  type="datetime-local"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Berakhir</label>
                <input
                  type="datetime-local"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                />
              </div>
            </div>
          </div>

          {/* Kategori Pemicu */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800">Kategori Pemicu</h3>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <label
                  key={cat.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 text-sm cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={form.trigger_category_ids.includes(cat.id)}
                    onChange={() => toggleTriggerCategory(cat.id)}
                  />
                  <span>{cat.name}</span>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Minimal Pembelian (Item)
                </label>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.min_quantity}
                  onChange={(e) => setForm({ ...form, min_quantity: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hitungan Kategori
                </label>
                <select
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.trigger_match_mode}
                  onChange={(e) =>
                    setForm({ ...form, trigger_match_mode: e.target.value as TriggerMatchMode })
                  }
                >
                  <option value="combined">Gabungan kategori terpilih</option>
                  <option value="any_single">Salah satu kategori</option>
                </select>
              </div>
            </div>
          </div>

          {/* Jenis & Kategori Hadiah */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800">Hadiah / Diskon</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jenis Hadiah
                </label>
                <select
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.reward_type}
                  onChange={(e) => setForm({ ...form, reward_type: e.target.value as RewardType })}
                >
                  <option value="free_product">Produk Gratis</option>
                  <option value="percentage_discount">Diskon Persentase (%)</option>
                  <option value="fixed_discount">Potongan Nominal (Rp)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kategori Hadiah
                </label>
                <select
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.reward_category_id}
                  onChange={(e) => setForm({ ...form, reward_category_id: e.target.value })}
                >
                  <option value="">-- Pilih Kategori --</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {form.reward_type === 'free_product' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jumlah Produk Gratis
                </label>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.free_quantity}
                  onChange={(e) => setForm({ ...form, free_quantity: Number(e.target.value) })}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {form.reward_type === 'percentage_discount' ? 'Diskon (%)' : 'Potongan (Rp)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={form.reward_type === 'percentage_discount' ? 100 : undefined}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={
                      form.reward_type === 'percentage_discount'
                        ? form.discount_percentage
                        : form.discount_amount
                    }
                    onChange={(e) =>
                      setForm(
                        form.reward_type === 'percentage_discount'
                          ? { ...form, discount_percentage: e.target.value }
                          : { ...form, discount_amount: e.target.value }
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cakupan Diskon
                  </label>
                  <select
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={form.discount_scope}
                    onChange={(e) =>
                      setForm({ ...form, discount_scope: e.target.value as DiscountScope })
                    }
                  >
                    <option value="all_items">Semua item di kategori hadiah</option>
                    <option value="limited_items">Batasi jumlah item</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Cakupan Pesanan */}
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800">Cakupan Jenis Pesanan</h3>
            <div className="flex flex-wrap gap-2">
              {ALL_ORDER_TYPES.map((ot) => (
                <label
                  key={ot.value}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 text-sm cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={form.allowed_order_types.includes(ot.value)}
                    onChange={() => toggleOrderType(ot.value)}
                  />
                  <span>{ot.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Pengaturan Tambahan */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800">Pengaturan Tambahan</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Maks. Pemakaian / Transaksi
                </label>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.max_uses_per_order}
                  onChange={(e) =>
                    setForm({ ...form, max_uses_per_order: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Prioritas (Lebih besar = lebih dulu)
                </label>
                <input
                  type="number"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Min. Nilai Transaksi (Opsional)
                </label>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.min_order_amount}
                  onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })}
                  placeholder="Contoh: 50000"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Maks. Potongan Harga (Opsional)
                </label>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.max_discount_amount}
                  onChange={(e) => setForm({ ...form, max_discount_amount: e.target.value })}
                  placeholder="Contoh: 20000"
                />
              </div>
            </div>
          </div>

          {/* Preview Aturan Promo */}
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
            <div className="font-semibold text-xs uppercase tracking-wide text-amber-700 mb-1">
              Preview Aturan Promo
            </div>
            <div>{previewText}</div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="ghost" onClick={() => setIsModalOpen(false)}>
              Batal
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Promo'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
