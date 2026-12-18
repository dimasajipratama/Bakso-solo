import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, Power, Tag } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { PageHeader, Card, Badge, Button, Modal, EmptyState } from '../../components/ui';
import { getPromoStatus, type PromoRecord, type PromoStatus, type PromoType } from './promoUtils';

interface ProductOption {
  id: string;
  name: string;
  selling_price: number;
  is_active: boolean;
}

interface PromoFormState {
  name: string;
  description: string;
  promo_type: PromoType;
  applies_to_all_products: boolean;
  qualifying_product_id: string;
  min_quantity: number;
  free_product_id: string;
  free_quantity: number;
  start_date: string;
  end_date: string;
  usage_limit: string;
  is_active: boolean;
}

function toDateInputValue(isoString: string): string {
  if (!isoString) return '';
  return isoString.slice(0, 10);
}

function getDefaultFormState(): PromoFormState {
  const today = new Date().toISOString().slice(0, 10);
  const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    name: '',
    description: '',
    promo_type: 'buy_x_get_y',
    applies_to_all_products: false,
    qualifying_product_id: '',
    min_quantity: 3,
    free_product_id: '',
    free_quantity: 1,
    start_date: today,
    end_date: nextMonth,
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
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PromoRecord[];
    },
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products-for-promo', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, selling_price, is_active')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return (data ?? []) as ProductOption[];
    },
  });

  const productMap = products.reduce<Record<string, ProductOption>>((acc, p) => {
    acc[p.id] = p;
    return acc;
  }, {});

  const saveMutation = useMutation({
    mutationFn: async (payload: PromoFormState) => {
      if (!businessId) throw new Error('Business ID tidak ditemukan.');
      if (!isOwner) throw new Error('Hanya Owner yang dapat mengelola promo.');
      if (!payload.name.trim()) throw new Error('Nama promo wajib diisi.');
      if (!payload.applies_to_all_products && !payload.qualifying_product_id) {
        throw new Error('Pilih produk yang memenuhi syarat atau centang seluruh produk.');
      }
      if (!payload.free_product_id) throw new Error('Pilih produk gratis.');
      if (payload.min_quantity < 1) throw new Error('Jumlah minimum pembelian minimal 1.');
      if (payload.free_quantity < 1) throw new Error('Jumlah produk gratis minimal 1.');
      if (!payload.start_date || !payload.end_date) {
        throw new Error('Tanggal mulai dan berakhir wajib diisi.');
      }
      if (payload.end_date < payload.start_date) {
        throw new Error('Tanggal berakhir tidak boleh sebelum tanggal mulai.');
      }

      const usageLimitNum = payload.usage_limit.trim() ? Number(payload.usage_limit) : null;
      if (usageLimitNum !== null && (!Number.isInteger(usageLimitNum) || usageLimitNum < 1)) {
        throw new Error('Batas penggunaan harus berupa angka bulat positif.');
      }

      const record = {
        business_id: businessId,
        name: payload.name.trim(),
        description: payload.description.trim() || null,
        promo_type: payload.promo_type,
        applies_to_all_products: payload.applies_to_all_products,
        qualifying_product_id: payload.applies_to_all_products ? null : payload.qualifying_product_id,
        min_quantity: Number(payload.min_quantity),
        free_product_id: payload.free_product_id,
        free_quantity: Number(payload.free_quantity),
        start_date: `${payload.start_date}T00:00:00.000Z`,
        end_date: `${payload.end_date}T23:59:59.999Z`,
        usage_limit: usageLimitNum,
        is_active: payload.is_active,
        updated_by: user?.id ?? null,
      };

      if (editingPromo) {
        const { error } = await supabase
          .from('promos')
          .update(record)
          .eq('id', editingPromo.id)
          .eq('business_id', businessId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('promos').insert({
          ...record,
          created_by: user?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promos', businessId] });
      queryClient.invalidateQueries({ queryKey: ['active-promos', businessId] });
      setIsModalOpen(false);
      setEditingPromo(null);
      setFormError(null);
    },
    onError: (err: Error) => {
      setFormError(err.message);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (promo: PromoRecord) => {
      if (!isOwner) throw new Error('Hanya Owner yang dapat mengubah status promo.');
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
    mutationFn: async (promo: PromoRecord) => {
      if (!isOwner) throw new Error('Hanya Owner yang dapat menghapus promo.');
      const { error } = await supabase
        .from('promos')
        .delete()
        .eq('id', promo.id)
        .eq('business_id', businessId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promos', businessId] });
      queryClient.invalidateQueries({ queryKey: ['active-promos', businessId] });
    },
  });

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
      applies_to_all_products: promo.applies_to_all_products,
      qualifying_product_id: promo.qualifying_product_id ?? '',
      min_quantity: promo.min_quantity,
      free_product_id: promo.free_product_id,
      free_quantity: promo.free_quantity,
      start_date: toDateInputValue(promo.start_date),
      end_date: toDateInputValue(promo.end_date),
      usage_limit: promo.usage_limit !== null ? String(promo.usage_limit) : '',
      is_active: promo.is_active,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Promo"
        description="Kelola promo penjualan otomatis untuk kasir dan pesanan"
        actions={
          isOwner ? (
            <Button onClick={openCreateModal}>
              <Plus className="w-4 h-4 mr-2" />
              Tambah Promo
            </Button>
          ) : null
        }
      />

      {!isOwner && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Anda memiliki akses lihat saja. Hanya <strong>Owner</strong> yang dapat membuat, mengubah, atau menghapus konfigurasi promo.
        </div>
      )}

      <Card>
        {loadingPromos ? (
          <div className="p-8 text-center text-sm text-stone-500">Memuat daftar promo...</div>
        ) : promos.length === 0 ? (
          <EmptyState
            icon={Tag}
            title="Belum ada promo"
            description={
              isOwner
                ? 'Buat promo pertama seperti Beli 3 Bakso Gratis 1 untuk menarik pelanggan.'
                : 'Belum ada promo yang dikonfigurasi oleh Owner.'
            }
            action={
              isOwner ? (
                <Button onClick={openCreateModal}>
                  <Plus className="w-4 h-4 mr-2" />
                  Tambah Promo
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                  <th className="py-3 px-4">Nama Promo</th>
                  <th className="py-3 px-4">Jenis Promo</th>
                  <th className="py-3 px-4">Produk Berlaku</th>
                  <th className="py-3 px-4">Periode</th>
                  <th className="py-3 px-4">Penggunaan</th>
                  <th className="py-3 px-4">Status</th>
                  {isOwner && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {promos.map((promo) => {
                  const status = getPromoStatus(promo);
                  const qualifyingName = promo.applies_to_all_products
                    ? 'Seluruh Produk'
                    : productMap[promo.qualifying_product_id ?? '']?.name ?? 'Produk Tertentu';
                  const freeName = productMap[promo.free_product_id]?.name ?? 'Produk Gratis';

                  return (
                    <tr key={promo.id} className="hover:bg-stone-50/60">
                      <td className="py-3 px-4">
                        <div className="font-medium text-stone-900">{promo.name}</div>
                        {promo.description && (
                          <div className="text-xs text-stone-500">{promo.description}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-stone-700">
                        {promo.promo_type === 'buy_x_get_y'
                          ? `Buy ${promo.min_quantity} Get ${promo.free_quantity}`
                          : `Min. Beli ${promo.min_quantity}, Gratis ${promo.free_quantity}`}
                      </td>
                      <td className="py-3 px-4 text-stone-700">
                        <div>Syarat: {qualifyingName}</div>
                        <div className="text-xs text-emerald-700">Gratis: {freeName}</div>
                      </td>
                      <td className="py-3 px-4 text-stone-600 text-xs">
                        <div>{toDateInputValue(promo.start_date)}</div>
                        <div>s/d {toDateInputValue(promo.end_date)}</div>
                      </td>
                      <td className="py-3 px-4 text-stone-700">
                        {promo.usage_count}
                        {promo.usage_limit !== null ? ` / ${promo.usage_limit}` : ' / ∞'}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={STATUS_BADGE_VARIANT[status]}>{status}</Badge>
                      </td>
                      {isOwner && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(promo)}
                              className="p-1.5 rounded-lg text-stone-600 hover:bg-stone-100"
                              title="Edit promo"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleMutation.mutate(promo)}
                              className="p-1.5 rounded-lg text-stone-600 hover:bg-stone-100"
                              title={promo.is_active ? 'Nonaktifkan promo' : 'Aktifkan promo'}
                            >
                              <Power className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Hapus promo "${promo.name}"?`)) {
                                  deleteMutation.mutate(promo);
                                }
                              }}
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                              title="Hapus promo"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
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
        title={editingPromo ? 'Edit Promo' : 'Tambah Promo'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate(form);
          }}
        >
          {formError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Nama Promo *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Contoh: Beli 3 Gratis 1"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Deskripsi (Opsional)</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Catatan singkat promo"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Jenis Promo *</label>
            <select
              value={form.promo_type}
              onChange={(e) => setForm({ ...form, promo_type: e.target.value as PromoType })}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="buy_x_get_y">Buy X Get Y (Beli X Gratis Y)</option>
              <option value="min_purchase_free_product">Minimal Pembelian, Gratis Produk Tertentu</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
              <input
                type="checkbox"
                checked={form.applies_to_all_products}
                onChange={(e) =>
                  setForm({
                    ...form,
                    applies_to_all_products: e.target.checked,
                    qualifying_product_id: e.target.checked ? '' : form.qualifying_product_id,
                  })
                }
              />
              Berlaku untuk seluruh produk
            </label>

            {!form.applies_to_all_products && (
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">
                  Produk yang Memenuhi Syarat *
                </label>
                <select
                  required
                  value={form.qualifying_product_id}
                  onChange={(e) => setForm({ ...form, qualifying_product_id: e.target.value })}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih Produk --</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">
                Jumlah Minimum Pembelian (X) *
              </label>
              <input
                type="number"
                min={1}
                required
                value={form.min_quantity}
                onChange={(e) => setForm({ ...form, min_quantity: Number(e.target.value) })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">
                Jumlah Produk Gratis (Y) *
              </label>
              <input
                type="number"
                min={1}
                required
                value={form.free_quantity}
                onChange={(e) => setForm({ ...form, free_quantity: Number(e.target.value) })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Produk Gratis (Y) *</label>
            <select
              required
              value={form.free_product_id}
              onChange={(e) => setForm({ ...form, free_product_id: e.target.value })}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="">-- Pilih Produk Gratis --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Tanggal Mulai *</label>
              <input
                type="date"
                required
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Tanggal Berakhir *</label>
              <input
                type="date"
                required
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">
              Batas Penggunaan Promo (Opsional)
            </label>
            <input
              type="number"
              min={1}
              value={form.usage_limit}
              onChange={(e) => setForm({ ...form, usage_limit: e.target.value })}
              placeholder="Kosongkan jika tidak terbatas"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            Status Aktif
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Promo'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
