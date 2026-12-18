import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR } from '@/lib/format';
import type { OrderDetail, Product } from '@/types/database';
import { Button, Input, Modal } from '@/components/ui';

interface EditableItem {
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
}

interface OwnerCompletedOrderModalProps {
  mode: 'edit' | 'void' | null;
  orderDetail: OrderDetail | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function OwnerCompletedOrderModal({
  mode,
  orderDetail,
  onClose,
  onSuccess,
}: OwnerCompletedOrderModalProps) {
  const { businessId, role } = useAuth();
  const queryClient = useQueryClient();

  const [items, setItems] = useState<EditableItem[]>([]);
  const [notes, setNotes] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [reason, setReason] = useState('');
  const [returnStock, setReturnStock] = useState(true);
  const [confirmStep, setConfirmStep] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState('');

  useEffect(() => {
    if (orderDetail && mode) {
      setItems(
        orderDetail.order_items.map((it) => ({
          product_id: it.product_id,
          product_name: it.product_name_snapshot,
          unit_price: Number(
            (it as { unit_price_snapshot?: number; unit_price?: number }).unit_price_snapshot ??
              (it as { unit_price?: number }).unit_price ??
              it.line_total / Math.max(1, it.quantity)
          ),
          quantity: Number(it.quantity),
        }))
      );
      setNotes(orderDetail.notes ?? '');
      setDeliveryAddress((orderDetail as { delivery_address?: string | null }).delivery_address ?? '');
      setReason('');
      setReturnStock(true);
      setConfirmStep(false);
      setErrorMsg(null);
      setSelectedProductId('');
    }
  }, [orderDetail, mode]);

  const { data: products = [] } = useQuery({
    queryKey: ['products-active-for-edit', businessId],
    enabled: mode === 'edit' && !!businessId && role === 'owner',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, selling_price, is_active')
        .eq('business_id', businessId!)
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return (data ?? []) as Pick<Product, 'id' | 'name' | 'selling_price' | 'is_active'>[];
    },
  });

  const newSubtotal = useMemo(
    () => items.reduce((sum, it) => sum + it.unit_price * it.quantity, 0),
    [items]
  );

  const discountAmount = useMemo(() => {
    if (!orderDetail) return 0;
    const disc = Number((orderDetail as { discount_amount?: number }).discount_amount ?? 0);
    return Math.min(disc, newSubtotal);
  }, [orderDetail, newSubtotal]);

  const newTotal = Math.max(0, newSubtotal - discountAmount);
  const oldTotal = Number(orderDetail?.total_amount ?? 0);
  const paidAmount = Number(orderDetail?.paid_amount ?? 0);
  const paymentDiff = newTotal - paidAmount;

  const editMutation = useMutation({
    mutationFn: async () => {
      if (!businessId || !orderDetail) throw new Error('Data pesanan tidak lengkap.');
      if (role !== 'owner') throw new Error('Hanya Owner yang dapat melakukan tindakan ini.');
      if (items.length === 0) throw new Error('Minimal harus ada 1 item produk.');

      const { error } = await supabase.rpc('owner_edit_completed_order_atomic', {
        p_business_id: businessId,
        p_order_id: orderDetail.id,
        p_items: items.map((it) => ({
          product_id: it.product_id,
          quantity: it.quantity,
        })),
        p_notes: notes || null,
        p_customer_id: orderDetail.customer_id ?? null,
        p_delivery_address: deliveryAddress || null,
        p_reason: reason.trim() || 'Koreksi pesanan selesai oleh Owner',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['order-detail', businessId, orderDetail?.id] });
      void queryClient.invalidateQueries({ queryKey: ['order-corrections', businessId, orderDetail?.id] });
      onSuccess();
      onClose();
    },
    onError: (err: Error) => {
      setErrorMsg(err.message);
      setConfirmStep(false);
    },
  });

  const voidMutation = useMutation({
    mutationFn: async () => {
      if (!businessId || !orderDetail) throw new Error('Data pesanan tidak lengkap.');
      if (role !== 'owner') throw new Error('Hanya Owner yang dapat melakukan tindakan ini.');
      if (reason.trim().length < 3) throw new Error('Alasan pembatalan minimal 3 karakter.');

      const { error } = await supabase.rpc('owner_void_completed_order_atomic', {
        p_business_id: businessId,
        p_order_id: orderDetail.id,
        p_reason: reason.trim(),
        p_return_stock: returnStock,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['order-detail', businessId, orderDetail?.id] });
      void queryClient.invalidateQueries({ queryKey: ['order-corrections', businessId, orderDetail?.id] });
      onSuccess();
      onClose();
    },
    onError: (err: Error) => {
      setErrorMsg(err.message);
      setConfirmStep(false);
    },
  });

  if (!mode || !orderDetail || role !== 'owner') return null;

  const handleAddProduct = () => {
    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod) return;
    setItems((prev) => {
      const existing = prev.find((it) => it.product_id === prod.id);
      if (existing) {
        return prev.map((it) =>
          it.product_id === prod.id ? { ...it, quantity: it.quantity + 1 } : it
        );
      }
      return [
        ...prev,
        {
          product_id: prod.id,
          product_name: prod.name,
          unit_price: Number(prod.selling_price),
          quantity: 1,
        },
      ];
    });
    setSelectedProductId('');
  };

  return (
    <Modal
      open={!!mode}
      onClose={onClose}
      title={
        mode === 'edit'
          ? `Edit Pesanan Selesai — ${orderDetail.order_number}`
          : `Batalkan Pesanan Selesai — ${orderDetail.order_number}`
      }
      size="lg"
    >
      <div className="space-y-4 text-sm">
        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {mode === 'edit' ? (
          <>
            {/* Items Editor */}
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#77736D]">
                Item Produk
              </div>
              <div className="space-y-2 rounded-lg border border-[#E9E6E0] bg-white p-3">
                {items.map((it, idx) => (
                  <div
                    key={it.product_id}
                    className="flex items-center justify-between gap-2 border-b border-[#E9E6E0] pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[#242424]">{it.product_name}</div>
                      <div className="text-xs text-[#96918A]">{formatIDR(it.unit_price)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) => {
                          const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: qty } : row))
                          );
                        }}
                        className="w-16 rounded border border-[#D4CFC7] px-2 py-1 text-right text-xs tabular-nums"
                      />
                      <div className="w-24 text-right font-medium tabular-nums">
                        {formatIDR(it.unit_price * it.quantity)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={items.length <= 1}
                        className="rounded p-1 text-[#96918A] hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                        title="Hapus item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {/* Add item row */}
                <div className="flex items-center gap-2 pt-2">
                  <select
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="flex-1 rounded-md border border-[#D4CFC7] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">+ Tambah produk...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatIDR(p.selling_price)})
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleAddProduct}
                    disabled={!selectedProductId}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah
                  </Button>
                </div>
              </div>
            </div>

            {/* Notes & Address */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#77736D]">Catatan</label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan pesanan..."
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#77736D]">
                  Alamat Pengiriman
                </label>
                <Input
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Alamat pengiriman..."
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">
                Alasan Koreksi (Internal)
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Salah input jumlah item"
              />
            </div>

            {/* Before vs After Comparison */}
            <div className="rounded-lg border border-[#E9E6E0] bg-[#F7F6F2] p-3 text-xs space-y-1.5">
              <div className="font-semibold text-[#242424]">Perbandingan Nilai & Dampak Pembayaran</div>
              <div className="flex justify-between">
                <span className="text-[#77736D]">Total Sebelumnya</span>
                <span className="tabular-nums font-medium">{formatIDR(oldTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#77736D]">Total Baru</span>
                <span className="tabular-nums font-semibold text-[#242424]">{formatIDR(newTotal)}</span>
              </div>
              <div className="flex justify-between border-t border-[#E9E6E0] pt-1.5">
                <span className="text-[#77736D]">Sudah Dibayar (Tidak Diubah Otomatis)</span>
                <span className="tabular-nums font-medium">{formatIDR(paidAmount)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Selisih Pembayaran</span>
                {paymentDiff > 0 ? (
                  <span className="text-[#A32D2C] tabular-nums">
                    Kurang Bayar {formatIDR(paymentDiff)}
                  </span>
                ) : paymentDiff < 0 ? (
                  <span className="text-amber-700 tabular-nums">
                    Lebih Bayar {formatIDR(Math.abs(paymentDiff))}
                  </span>
                ) : (
                  <span className="text-emerald-700">Lunas (Selisih Rp 0)</span>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-1">
                <div className="font-semibold">Perhatian Pembatalan Pesanan Selesai (Void)</div>
                <p>
                  Pesanan akan dibatalkan secara aman tanpa menghapus riwayat transaksi. Jurnal
                  pendapatan akan dibalik secara otomatis. Pembayaran yang sudah masuk (
                  {formatIDR(paidAmount)}) tidak otomatis dikembalikan ke pelanggan.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#242424]">
              <input
                type="checkbox"
                checked={returnStock}
                onChange={(e) => setReturnStock(e.target.checked)}
                className="h-4 w-4 rounded border-[#D4CFC7]"
              />
              <span>Kembalikan stok bahan baku ke inventaris (dan balikkan HPP)</span>
            </label>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">
                Alasan Pembatalan *
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Wajib diisi (minimal 3 karakter)..."
              />
            </div>
          </>
        )}

        {/* Confirmation & Actions */}
        {confirmStep ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-2">
            <div className="font-semibold">
              Konfirmasi Akhir: Tindakan ini akan mencatat jurnal koreksi akuntansi dan riwayat
              internal. Lanjutkan?
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setConfirmStep(false)}>
                Batal
              </Button>
              <Button
                size="sm"
                variant="danger"
                loading={editMutation.isPending || voidMutation.isPending}
                onClick={() => {
                  if (mode === 'edit') editMutation.mutate();
                  else voidMutation.mutate();
                }}
              >
                Ya, Terapkan Koreksi
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2 border-t border-[#E9E6E0] pt-3">
            <Button variant="secondary" onClick={onClose}>
              Batal
            </Button>
            <Button
              variant={mode === 'void' ? 'danger' : 'primary'}
              disabled={mode === 'void' ? reason.trim().length < 3 : items.length === 0}
              onClick={() => setConfirmStep(true)}
            >
              {mode === 'edit' ? 'Simpan Perubahan' : 'Batalkan Pesanan (Void)'}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
