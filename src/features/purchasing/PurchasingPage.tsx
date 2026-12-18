import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Plus, Trash2, Truck, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDateTime } from '@/lib/format';
import {
  convertQuantityToBase,
  convertUnitCostToBase,
  getConversionMultiplier,
  type UnitConversion,
} from '@/lib/units';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

interface SupplierRow {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
}

interface IngredientOption {
  id: string;
  name: string;
  sku: string;
  base_unit_id: string;
  units?: { code: string; name: string } | null;
}

interface UnitOption {
  id: string;
  code: string;
  name: string;
}

interface PurchaseItemDraft {
  ingredient_id: string;
  unit_id: string;
  quantity: string;
  unit_cost: string;
}

interface PurchaseRow {
  id: string;
  purchase_number: string;
  payment_type: 'cash' | 'credit';
  status: string;
  total_amount: number;
  paid_amount: number;
  notes: string | null;
  created_at: string;
  suppliers?: { name: string } | null;
}

interface PurchaseDetailItem {
  id: string;
  quantity: number;
  base_quantity: number;
  unit_cost: number;
  total_cost: number;
  ingredients?: { name: string; sku: string } | null;
  units?: { code: string; name: string } | null;
}

export function PurchasingPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canCreate = hasPermission('purchasing.create');

  // Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supError, setSupError] = useState('');

  // Purchase Modal
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [paymentType, setPaymentType] = useState<'cash' | 'credit'>('cash');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [items, setItems] = useState<PurchaseItemDraft[]>([
    { ingredient_id: '', unit_id: '', quantity: '1', unit_cost: '0' },
  ]);
  const [purchaseError, setPurchaseError] = useState('');

  // Detail Modal
  const [detailPurchase, setDetailPurchase] = useState<PurchaseRow | null>(null);

  const { data: purchases, isLoading } = useQuery({
    queryKey: ['purchases', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('purchases')
        .select('*, suppliers(name)')
        .eq('business_id', businessId!)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data as PurchaseRow[];
    },
  });

  const { data: suppliers } = useQuery({
    queryKey: ['suppliers', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('suppliers')
        .select('id, name, contact_person, phone')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return data as SupplierRow[];
    },
  });

  const { data: ingredients } = useQuery({
    queryKey: ['ingredients-options', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('ingredients')
        .select('id, name, sku, base_unit_id, units(code, name)')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return data as unknown as IngredientOption[];
    },
  });

  const { data: units } = useQuery({
    queryKey: ['units', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('units')
        .select('id, code, name')
        .eq('business_id', businessId!)
        .order('name');
      if (error) throw error;
      return data as UnitOption[];
    },
  });

  const { data: unitConversions } = useQuery({
    queryKey: ['unit-conversions', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('unit_conversions')
        .select('from_unit_id, to_unit_id, multiplier')
        .eq('business_id', businessId!);
      if (error) throw error;
      return data as UnitConversion[];
    },
  });

  const { data: detailItems, isLoading: isLoadingDetail } = useQuery({
    queryKey: ['purchase-items', detailPurchase?.id],
    enabled: !!detailPurchase?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('purchase_items')
        .select('id, quantity, base_quantity, unit_cost, total_cost, ingredients(name, sku), units(code, name)')
        .eq('purchase_id', detailPurchase!.id);
      if (error) throw error;
      return data as unknown as PurchaseDetailItem[];
    },
  });

  const createSupplierMutation = useMutation({
    mutationFn: async () => {
      if (!businessId) throw new Error('Business ID tidak ditemukan.');
      if (!supName.trim()) throw new Error('Nama supplier wajib diisi.');
      const { error } = await supabase.from('suppliers').insert({
        business_id: businessId,
        name: supName.trim(),
        contact_person: supContact.trim() || null,
        phone: supPhone.trim() || null,
        address: supAddress.trim() || null,
        is_active: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers', businessId] });
      setSupplierModalOpen(false);
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupAddress('');
    },
    onError: (err: Error) => {
      setSupError(err.message || 'Gagal menambahkan supplier.');
    },
  });

  const createPurchaseMutation = useMutation({
    mutationFn: async () => {
      if (!businessId) throw new Error('Business ID tidak ditemukan.');
      if (!selectedSupplierId) throw new Error('Pilih supplier terlebih dahulu.');
      if (items.length === 0) throw new Error('Tambahkan minimal 1 bahan baku.');

      const formattedItems = items.map((item, idx) => {
        const qty = Number(item.quantity);
        const cost = Number(item.unit_cost);
        if (!item.ingredient_id) throw new Error(`Baris ${idx + 1}: pilih bahan baku.`);
        if (!item.unit_id) throw new Error(`Baris ${idx + 1}: pilih satuan.`);
        if (Number.isNaN(qty) || qty <= 0) throw new Error(`Baris ${idx + 1}: jumlah harus > 0.`);
        if (Number.isNaN(cost) || cost < 0) throw new Error(`Baris ${idx + 1}: harga beli harus >= 0.`);

        const ing = ingredients?.find((i) => i.id === item.ingredient_id);
        if (!ing) throw new Error(`Baris ${idx + 1}: bahan baku tidak ditemukan.`);

        const multiplier = getConversionMultiplier(
          item.unit_id,
          ing.base_unit_id,
          unitConversions ?? [],
        );
        const baseQty = convertQuantityToBase(
          qty,
          item.unit_id,
          ing.base_unit_id,
          unitConversions ?? [],
        );
        const baseUnitCost = convertUnitCostToBase(cost, multiplier);

        return {
          ingredient_id: item.ingredient_id,
          unit_id: item.unit_id,
          quantity: qty,
          base_quantity: baseQty,
          unit_cost: baseUnitCost,
        };
      });

      const { error } = await supabase.rpc('receive_purchase_atomic', {
        p_business_id: businessId,
        p_supplier_id: selectedSupplierId,
        p_payment_type: paymentType,
        p_items: formattedItems,
        p_notes: purchaseNotes.trim() || null,
        p_idempotency_key: crypto.randomUUID(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchases', businessId] });
      queryClient.invalidateQueries({ queryKey: ['ingredients', businessId] });
      setPurchaseModalOpen(false);
      setSelectedSupplierId('');
      setPaymentType('cash');
      setPurchaseNotes('');
      setItems([{ ingredient_id: '', unit_id: '', quantity: '1', unit_cost: '0' }]);
    },
    onError: (err: Error) => {
      setPurchaseError(err.message || 'Gagal menyimpan transaksi pembelian.');
    },
  });

  const handleIngredientChange = (index: number, ingredientId: string) => {
    const ing = ingredients?.find((i) => i.id === ingredientId);
    setItems((prev) =>
      prev.map((row, i) =>
        i === index
          ? { ...row, ingredient_id: ingredientId, unit_id: ing?.base_unit_id ?? row.unit_id }
          : row
      )
    );
  };

  const handleItemFieldChange = (
    index: number,
    field: keyof PurchaseItemDraft,
    value: string
  ) => {
    setItems((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  };

  const totalDraft = items.reduce((sum, item) => {
    const q = Number(item.quantity) || 0;
    const c = Number(item.unit_cost) || 0;
    return sum + q * c;
  }, 0);

  const statusVariant = (status: string) => {
    if (status === 'received' || status === 'paid' || status === 'completed') return 'success';
    if (status === 'cancelled') return 'danger';
    if (status === 'pending' || status === 'partial' || status === 'partial_paid') return 'warning';
    return 'neutral';
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pembelian & Supplier"
        description="Riwayat pembelian bahan baku (tunai & kredit)"
        actions={
          canCreate ? (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSupError('');
                  setSupplierModalOpen(true);
                }}
              >
                <UserPlus className="mr-1.5 h-4 w-4" />
                Tambah Supplier
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setPurchaseError('');
                  setPurchaseModalOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Buat Pembelian
              </Button>
            </div>
          ) : null
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">No. PO</th>
                <th className="px-4 py-2.5">Supplier</th>
                <th className="px-4 py-2.5">Tipe</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-right">Dibayar</th>
                <th className="px-4 py-2.5 text-right">Tanggal</th>
                <th className="px-4 py-2.5 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat pembelian...
                  </td>
                </tr>
              ) : (purchases ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={Truck}
                      title="Belum ada data pembelian"
                      description="Riwayat purchase order bahan baku akan tampil di sini."
                    />
                  </td>
                </tr>
              ) : (
                purchases?.map((po) => (
                  <tr
                    key={po.id}
                    className="cursor-pointer transition-colors hover:bg-[#F7F6F2]/70"
                    onClick={() => setDetailPurchase(po)}
                  >
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                      {po.purchase_number}
                    </td>
                    <td className="px-4 py-2.5 text-[#242424]">
                      {po.suppliers?.name ?? '-'}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-medium uppercase text-[#77736D]">
                      {po.payment_type === 'cash' ? 'Tunai' : 'Utang'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={statusVariant(po.status)}>{po.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {formatIDR(po.total_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {formatIDR(po.paid_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(po.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailPurchase(po);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Tambah Supplier */}
      <Modal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title="Tambah Supplier Baru"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSupError('');
            createSupplierMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {supError && (
            <div className="rounded-md bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">
              {supError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Nama Supplier</label>
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Contoh: PT Sumber Daging"
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Kontak Person</label>
              <input
                type="text"
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
                placeholder="Nama PIC"
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">No. Telepon</label>
              <input
                type="text"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="0812..."
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Alamat</label>
            <input
              type="text"
              value={supAddress}
              onChange={(e) => setSupAddress(e.target.value)}
              placeholder="Alamat supplier..."
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSupplierModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={createSupplierMutation.isPending}>
              {createSupplierMutation.isPending ? 'Menyimpan...' : 'Simpan Supplier'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Buat Pembelian */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="Buat Transaksi Pembelian"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPurchaseError('');
            createPurchaseMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {purchaseError && (
            <div className="rounded-md bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">
              {purchaseError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Supplier</label>
              <select
                required
                value={selectedSupplierId}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              >
                <option value="">Pilih supplier</option>
                {suppliers?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Metode Pembayaran</label>
              <select
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value as 'cash' | 'credit')}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              >
                <option value="cash">Tunai (Cash)</option>
                <option value="credit">Utang (Credit)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#77736D]">Item Bahan Baku</label>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { ingredient_id: '', unit_id: '', quantity: '1', unit_cost: '0' },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Tambah Baris
              </Button>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-end gap-2 rounded-md border border-[#E9E6E0] bg-[#F7F6F2]/50 p-2"
                >
                  <div className="col-span-4">
                    <label className="mb-0.5 block text-[11px] text-[#77736D]">Bahan</label>
                    <select
                      required
                      value={item.ingredient_id}
                      onChange={(e) => handleIngredientChange(idx, e.target.value)}
                      className="w-full rounded border border-[#D8D3C8] bg-white px-2 py-1.5 text-xs text-[#242424]"
                    >
                      <option value="">Pilih bahan</option>
                      {ingredients?.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="mb-0.5 block text-[11px] text-[#77736D]">Satuan</label>
                    <select
                      required
                      value={item.unit_id}
                      onChange={(e) => handleItemFieldChange(idx, 'unit_id', e.target.value)}
                      className="w-full rounded border border-[#D8D3C8] bg-white px-2 py-1.5 text-xs text-[#242424]"
                    >
                      <option value="">Satuan</option>
                      {units?.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="mb-0.5 block text-[11px] text-[#77736D]">Jumlah</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      required
                      value={item.quantity}
                      onChange={(e) => handleItemFieldChange(idx, 'quantity', e.target.value)}
                      className="w-full rounded border border-[#D8D3C8] bg-white px-2 py-1.5 text-xs text-[#242424]"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="mb-0.5 block text-[11px] text-[#77736D]">Harga Beli</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={item.unit_cost}
                      onChange={(e) => handleItemFieldChange(idx, 'unit_cost', e.target.value)}
                      className="w-full rounded border border-[#D8D3C8] bg-white px-2 py-1.5 text-xs text-[#242424]"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1.5 text-[#96918A] hover:bg-[#FDECEC] hover:text-[#B42318]"
                        title="Hapus baris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Catatan</label>
            <input
              type="text"
              value={purchaseNotes}
              onChange={(e) => setPurchaseNotes(e.target.value)}
              placeholder="Nomor nota supplier atau catatan..."
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between border-t border-[#E9E6E0] pt-3">
            <span className="text-xs font-medium text-[#77736D]">Total Pembelian</span>
            <span className="text-base font-semibold text-[#242424] tabular-nums">
              {formatIDR(totalDraft)}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPurchaseModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={createPurchaseMutation.isPending}>
              {createPurchaseMutation.isPending ? 'Menyimpan...' : 'Simpan Pembelian'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Detail Pembelian */}
      <Modal
        open={!!detailPurchase}
        onClose={() => setDetailPurchase(null)}
        title={`Detail Pembelian ${detailPurchase?.purchase_number ?? ''}`}
      >
        {detailPurchase && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-md bg-[#F7F6F2] p-3 text-xs">
              <div>
                <span className="text-[#77736D]">Supplier:</span>{' '}
                <span className="font-medium text-[#242424]">
                  {detailPurchase.suppliers?.name ?? '-'}
                </span>
              </div>
              <div>
                <span className="text-[#77736D]">Metode:</span>{' '}
                <span className="font-medium text-[#242424]">
                  {detailPurchase.payment_type === 'cash' ? 'Tunai' : 'Utang'}
                </span>
              </div>
              <div>
                <span className="text-[#77736D]">Status:</span>{' '}
                <Badge variant={statusVariant(detailPurchase.status)}>
                  {detailPurchase.status}
                </Badge>
              </div>
              <div>
                <span className="text-[#77736D]">Tanggal:</span>{' '}
                <span className="text-[#242424]">
                  {formatDateTime(detailPurchase.created_at)}
                </span>
              </div>
              {detailPurchase.notes && (
                <div className="col-span-2">
                  <span className="text-[#77736D]">Catatan:</span>{' '}
                  <span className="text-[#242424]">{detailPurchase.notes}</span>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-md border border-[#E9E6E0]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase text-[#77736D]">
                  <tr>
                    <th className="px-3 py-2">Bahan</th>
                    <th className="px-3 py-2 text-right">Jumlah</th>
                    <th className="px-3 py-2 text-right">Harga Beli</th>
                    <th className="px-3 py-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9E6E0]">
                  {isLoadingDetail ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-center text-[#96918A]">
                        Memuat item...
                      </td>
                    </tr>
                  ) : (detailItems ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-center text-[#96918A]">
                        Tidak ada item.
                      </td>
                    </tr>
                  ) : (
                    detailItems?.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 font-medium text-[#242424]">
                          {item.ingredients?.name ?? '-'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {item.quantity} {item.units?.code ?? ''}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatIDR(item.unit_cost)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums">
                          {formatIDR(item.total_cost)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-[#E9E6E0] pt-2 text-xs">
              <span className="font-medium text-[#77736D]">Total Pembelian</span>
              <span className="text-sm font-semibold text-[#242424] tabular-nums">
                {formatIDR(detailPurchase.total_amount)}
              </span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
