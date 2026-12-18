import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle, XCircle, CreditCard, ShoppingBag, Eye } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDateTime, generateIdempotencyKey } from '@/lib/format';
import type { Order, PaymentMethod } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

export function OrdersPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [overrideStock, setOverrideStock] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: orders, isLoading } = useQuery({
    queryKey: ['orders', businessId, statusFilter],
    enabled: !!businessId,
    queryFn: async () => {
      let q = supabase
        .from('orders')
        .select('*, customers(name)')
        .eq('business_id', businessId!)
        .order('created_at', { ascending: false })
        .limit(50);
      if (statusFilter !== 'all') q = q.eq('status', statusFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data as Order[];
    },
  });

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOrder) return;
      const { error } = await supabase.rpc('process_payment_atomic', {
        p_business_id: businessId,
        p_order_id: selectedOrder.id,
        p_payment_method: payMethod,
        p_amount: Number(payAmount),
        p_idempotency_key: generateIdempotencyKey('PAY'),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionError(null);
      setSelectedOrder(null);
      setPayAmount('');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const completeMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc('complete_order_atomic', {
        p_business_id: businessId,
        p_order_id: orderId,
        p_override_stock: overrideStock,
        p_override_reason: overrideStock ? overrideReason : null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionError(null);
      setOverrideStock(false);
      setOverrideReason('');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const cancelMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc('cancel_order_atomic', {
        p_business_id: businessId,
        p_order_id: orderId,
        p_reason: 'Dibatalkan oleh staff',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const statusVariant = (status: string) => {
    if (status === 'completed' || status === 'paid') return 'success';
    if (status === 'cancelled' || status === 'void') return 'danger';
    if (status === 'pending' || status === 'open') return 'warning';
    if (status === 'processing') return 'info';
    return 'neutral';
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Manajemen Pesanan"
        description="Daftar transaksi, pembayaran, dan penyelesaian pesanan"
        actions={
          hasPermission('orders.create') && (
            <Link to="/orders/new">
              <Button>
                <Plus className="h-4 w-4" />
                Pesanan Baru
              </Button>
            </Link>
          )
        }
      />

      {actionError && (
        <div className="rounded-lg border border-[#F3D0D0] bg-[#FDF1F1] px-4 py-3 text-[13px] text-[#A32D2C]">
          {actionError}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {['all', 'pending', 'processing', 'completed', 'cancelled'].map((st) => (
          <button
            key={st}
            onClick={() => setStatusFilter(st)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
              statusFilter === st
                ? 'bg-[#A74738] text-white'
                : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]'
            }`}
          >
            {st === 'all' ? 'Semua' : st}
          </button>
        ))}
      </div>

      {/* Orders List (Mobile) & Table (Desktop) */}
      <Card className="overflow-hidden">
        {/* Mobile Card List */}
        <div className="divide-y divide-[#E9E6E0] sm:hidden">
          {isLoading ? (
            <div className="px-4 py-8 text-center text-[13px] text-[#96918A]">
              Memuat pesanan...
            </div>
          ) : (orders ?? []).length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Tidak ada pesanan"
              description="Belum ada pesanan dengan filter status yang dipilih."
            />
          ) : (
            orders?.map((order) => (
              <div key={order.id} className="space-y-3 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#242424]">
                        {order.order_number}
                      </span>
                      <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
                    </div>
                    <p className="mt-1 truncate text-[13px] text-[#77736D]">
                      {order.customers?.name ?? 'Umum'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[14px] font-semibold text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </p>
                    <p className="text-[11px] text-[#77736D] tabular-nums">
                      Bayar {formatIDR(order.paid_amount)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#96918A] tabular-nums">
                    {formatDateTime(order.created_at)}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDetailOrder(order)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Detail
                    </Button>
                    {order.status !== 'cancelled' &&
                      order.paid_amount < order.total_amount &&
                      hasPermission('payments.process') && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedOrder(order);
                            setPayAmount(String(order.total_amount - order.paid_amount));
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Bayar
                        </Button>
                      )}
                    {order.status === 'pending' && hasPermission('orders.update') && (
                      <Button
                        size="sm"
                        onClick={() => completeMutation.mutate(order.id)}
                        className="bg-[#1E6B47] hover:bg-[#18583B]"
                      >
                        <CheckCircle className="h-3.5 w-3.5" />
                        Selesai
                      </Button>
                    )}
                    {order.status === 'pending' && hasPermission('orders.cancel') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => cancelMutation.mutate(order.id)}
                        className="text-[#A32D2C] hover:bg-[#FDF1F1] hover:text-[#A32D2C]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Batal
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">No. Order</th>
                <th className="px-4 py-2.5">Pelanggan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-right">Dibayar</th>
                <th className="px-4 py-2.5">Waktu</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat pesanan...
                  </td>
                </tr>
              ) : (orders ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={ShoppingBag}
                      title="Tidak ada pesanan"
                      description="Belum ada pesanan dengan filter status yang dipilih."
                    />
                  </td>
                </tr>
              ) : (
                orders?.map((order) => (
                  <tr key={order.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                      {order.order_number}
                    </td>
                    <td className="px-4 py-2.5 text-[#77736D]">
                      {order.customers?.name ?? 'Umum'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {formatIDR(order.paid_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(order.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetailOrder(order)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Detail
                        </Button>
                        {order.status !== 'cancelled' &&
                          order.paid_amount < order.total_amount &&
                          hasPermission('payments.process') && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setSelectedOrder(order);
                                setPayAmount(String(order.total_amount - order.paid_amount));
                              }}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              Bayar
                            </Button>
                          )}
                        {order.status === 'pending' && hasPermission('orders.update') && (
                          <Button
                            size="sm"
                            onClick={() => completeMutation.mutate(order.id)}
                            className="bg-[#1E6B47] hover:bg-[#18583B]"
                          >
                            <CheckCircle className="h-3.5 w-3.5" />
                            Selesai
                          </Button>
                        )}
                        {order.status === 'pending' && hasPermission('orders.cancel') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelMutation.mutate(order.id)}
                            className="text-[#A32D2C] hover:bg-[#FDF1F1] hover:text-[#A32D2C]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Batal
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Order Detail Modal */}
      <Modal
        open={!!detailOrder}
        onClose={() => setDetailOrder(null)}
        title={`Detail Pesanan ${detailOrder?.order_number ?? ''}`}
      >
        {detailOrder && (
          <div className="space-y-3 text-[13px]">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-xs text-[#96918A]">Pelanggan</div>
                <div className="font-medium text-[#242424]">
                  {detailOrder.customers?.name ?? 'Umum'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#96918A]">Jenis Pesanan</div>
                <div className="font-medium text-[#242424]">
                  {detailOrder.order_type === 'delivery'
                    ? 'Delivery'
                    : detailOrder.order_type === 'pickup'
                      ? 'Pickup'
                      : 'Dine-in'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#96918A]">Status</div>
                <div className="mt-0.5">
                  <Badge variant={statusVariant(detailOrder.status)}>{detailOrder.status}</Badge>
                </div>
              </div>
              <div>
                <div className="text-xs text-[#96918A]">Waktu</div>
                <div className="text-[#242424] tabular-nums">
                  {formatDateTime(detailOrder.created_at)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#96918A]">Total</div>
                <div className="font-semibold text-[#242424] tabular-nums">
                  {formatIDR(detailOrder.total_amount)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#96918A]">Dibayar</div>
                <div className="text-[#242424] tabular-nums">
                  {formatIDR(detailOrder.paid_amount)}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs text-[#96918A]">Alamat</div>
              <div className="mt-1 whitespace-pre-wrap rounded-md border border-[#E9E6E0] bg-[#F7F6F2] px-3 py-2 text-[#242424]">
                {detailOrder.address || '-'}
              </div>
            </div>

            {detailOrder.notes && (
              <div>
                <div className="text-xs text-[#96918A]">Catatan</div>
                <div className="mt-1 whitespace-pre-wrap rounded-md border border-[#E9E6E0] bg-[#F7F6F2] px-3 py-2 text-[#242424]">
                  {detailOrder.notes}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setDetailOrder(null)}>
                Tutup
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Payment Modal */}
      <Modal
        open={!!selectedOrder}
        onClose={() => setSelectedOrder(null)}
        title={`Pembayaran ${selectedOrder?.order_number ?? ''}`}
        description={
          selectedOrder
            ? `Sisa tagihan: ${formatIDR(selectedOrder.total_amount - selectedOrder.paid_amount)}`
            : undefined
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#242424]">
              Metode Pembayaran
            </label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
            >
              <option value="cash">Cash (Tunai)</option>
              <option value="qris">QRIS</option>
              <option value="bank_transfer">Transfer Bank</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Jumlah Bayar</label>
            <input
              type="number"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] tabular-nums focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSelectedOrder(null)}>
              Batal
            </Button>
            <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
              {payMutation.isPending ? 'Memproses...' : 'Simpan Pembayaran'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
