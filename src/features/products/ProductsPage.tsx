import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, UtensilsCrossed } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR } from '@/lib/format';
import type { Product } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

export function ProductsPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const { data: products, isLoading } = useQuery({
    queryKey: ['products', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('*, product_categories(name)')
        .eq('business_id', businessId!)
        .order('name');
      if (error) throw error;
      return data as Product[];
    },
  });

  const { data: categories } = useQuery({
    queryKey: ['product-categories', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('product_categories')
        .select('id, name')
        .eq('business_id', businessId!)
        .order('sort_order');
      if (error) throw error;
      return data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('products').insert({
        business_id: businessId,
        sku,
        name,
        selling_price: Number(price),
        category_id: categoryId || null,
        is_active: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setShowModal(false);
      setSku('');
      setName('');
      setPrice('');
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Produk & Menu"
        description="Kelola daftar menu, SKU, harga jual, dan kategori"
        actions={
          hasPermission('products.create') && (
            <Button onClick={() => setShowModal(true)}>
              <Plus className="h-4 w-4" />
              Tambah Produk
            </Button>
          )
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-4 py-2.5">Nama Produk</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="px-4 py-2.5 text-right">Harga Jual</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat produk...
                  </td>
                </tr>
              ) : (products ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={UtensilsCrossed}
                      title="Belum ada produk"
                      description="Tambahkan menu pertama Anda untuk mulai menerima pesanan."
                    />
                  </td>
                </tr>
              ) : (
                products?.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-2.5 font-mono text-xs text-[#77736D]">{p.sku}</td>
                    <td className="px-4 py-2.5 font-medium text-[#242424]">{p.name}</td>
                    <td className="px-4 py-2.5 text-[#77736D]">
                      {p.product_categories?.name ?? '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {formatIDR(p.selling_price)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={p.is_active ? 'success' : 'neutral'}>
                        {p.is_active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Tambah Produk Baru"
        description="Masukkan detail menu yang akan dijual di kasir"
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[#242424]">SKU</label>
            <input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
              placeholder="BKS-001"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Nama Produk</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
              placeholder="Bakso Urat Komplit"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Kategori</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
            >
              <option value="">-- Pilih Kategori --</option>
              {categories?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Harga Jual (IDR)</label>
            <input
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] tabular-nums focus:border-[#A74738] focus:outline-none"
              placeholder="20000"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setShowModal(false)}>
              Batal
            </Button>
            <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
