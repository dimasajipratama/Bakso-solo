import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Pencil, Ban, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime, formatIDR } from '@/lib/format';
import type { BusinessInfo, Order, OrderDetail } from '@/types/database';
import { Badge, Button, Modal } from '@/components/ui';
import {
  computeOrderSummary,
  getOrderTypeLabel,
  getPaymentMethodLabel,
  getPaymentStatus,
} from './orderReceiptUtils';
import { ThermalReceiptPreview } from './ThermalReceiptPreview';
import { OwnerCompletedOrderModal } from './OwnerCompletedOrderModal';
import {
  formatCountdown,
  formatJakartaTime,
  getOrderStatusLabel,
  getRemainingSeconds,
} from './orderStatusUtils';

interface OrderDetailModalProps {
  order: Order | null;
  onClose: () => void;
  statusVariant: (status: string) => 'success' | 'danger' | 'warning' | 'info' | 'neutral';
}

export function OrderDetailModal({
  order,
  onClose,
  statusVariant,
}: OrderDetailModalProps) {
  const { businessId, role } = useAuth();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isOwner = role === 'owner';
  const [showReceipt, setShowReceipt] = useState(false);
  const [ownerActionMode, setOwnerActionMode] = useState<'edit' | 'void' | null>(null);

  useEffect(() => {
    setShowReceipt(false);
    setOwnerActionMode(null);
  }, [order?.id]);

  const { data: orderDetail, isLoading, isError, error } = useQuery({
    queryKey: ['order-detail', businessId, order?.id],
    enabled: !!order?.id && !!businessId,
    queryFn: async () => {
      const orderId = order!.id;
      const bizId = businessId!;

      const [orderRes, itemsRes, promosRes, paymentsRes] = await Promise.all([
        supabase
          .from('orders')
          .select('*, customers(name, phone)')
          .eq('id', orderId)
          .eq('business_id', bizId)
          .single(),
        supabase
          .from('order_items')
          .select('*')
          .eq('order_id', orderId)
          .eq('business_id', bizId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
        supabase
          .from('order_promos')
          .select('*')
          .eq('order_id', orderId)
          .eq('business_id', bizId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
        supabase
          .from('payments')
          .select('*')
          .eq('order_id', orderId)
          .eq('business_id', bizId)
          .order('paid_at', { ascending: true })
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
      ]);

      if (orderRes.error) throw orderRes.error;
      if (itemsRes.error) throw itemsRes.error;
      if (promosRes.error) throw promosRes.error;
      if (paymentsRes.error) throw paymentsRes.error;

      return {
        ...orderRes.data,
        order_items: itemsRes.data ?? [],
        order_promos: promosRes.data ?? [],
        payments: paymentsRes.data ?? [],
      } as OrderDetail;
    },
  });

  const { data: businessInfo } = useQuery({
    queryKey: ['business-info', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('businesses')
        .select('id, name, address, phone')
        .eq('id', businessId!)
        .single();
      if (error) throw error;
      return data as BusinessInfo;
    },
  });

  const { data: corrections = [] } = useQuery({
    queryKey: ['order-corrections', businessId, order?.id],
    enabled: isOwner && !!order?.id && !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('order_corrections')
        .select('id, correction_type, corrected_at, reason, financial_impact, status')
        .eq('business_id', businessId!)
        .eq('order_id', order!.id)
        .order('corrected_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const activeOrder = orderDetail ?? (order ? { ...order, order_items: [], order_promos: [], payments: [] } : null);

  useEffect(() => {
    if (activeOrder?.status !== 'processing') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeOrder?.status]);
  const paymentStatus = activeOrder
    ? getPaymentStatus(activeOrder.total_amount, activeOrder.paid_amount)
    : null;
  const summary = activeOrder ? computeOrderSummary(activeOrder) : null;

  return (
    <Modal
      open={!!order}
      onClose={onClose}
      title={
        showReceipt
          ? `Preview Struk ${order?.order_number ?? ''}`
          : `Detail Invoice ${order?.order_number ?? ''}`
      }
    >
      {!order ? null : showReceipt && orderDetail ? (
        <ThermalReceiptPreview
          order={orderDetail}
          business={businessInfo ?? null}
          onBack={() => setShowReceipt(false)}
        />
      ) : (
        <div className="space-y-4 text-[13px]">
          {/* Header Info */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E9E6E0] bg-[#F7F6F2] p-3 sm:grid-cols-2">
            <div>
              <div className="text-xs text-[#96918A]">Nomor Invoice</div>
              <div className="font-mono font-semibold text-[#242424] break-all">
                {order.order_number}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#96918A]">Tanggal & Waktu</div>
              <div className="text-[#242424] tabular-nums">
                {formatDateTime(order.created_at)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#96918A]">Status Pesanan</div>
              <div className="mt-0.5">
                <Badge variant={statusVariant(activeOrder?.status ?? order.status)}>
                  {getOrderStatusLabel(activeOrder?.status ?? order.status)}
                </Badge>
              </div>
            </div>
            <div>
              <div className="text-xs text-[#96918A]">Status Pembayaran</div>
              <div className="mt-0.5">
                {paymentStatus && (
                  <Badge variant={paymentStatus.variant}>{paymentStatus.label}</Badge>
                )}
              </div>
            </div>
          </div>

          {(activeOrder?.status ?? order.status) === 'processing' &&
            (activeOrder?.processing_started_at ?? order.processing_started_at) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4E3F3] bg-[#F2F7FC] px-3.5 py-2.5 text-xs text-[#2F5E8E]">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 shrink-0" />
                  <div>
                    <span className="font-semibold">Sedang Diproses</span>
                    <span className="ml-2 text-[#546E8A]">
                      Mulai{' '}
                      {formatJakartaTime(
                        activeOrder?.processing_started_at ?? order.processing_started_at
                      )}{' '}
                      WIB • Selesai otomatis
                    </span>
                  </div>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {formatCountdown(
                    getRemainingSeconds(
                      activeOrder?.processing_started_at ?? order.processing_started_at,
                      activeOrder?.processing_duration_seconds ??
                        order.processing_duration_seconds ??
                        300,
                      nowMs
                    )
                  )}
                </span>
              </div>
            )}

          {/* Customer & Order Type */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="text-xs text-[#96918A]">Pelanggan</div>
              <div className="font-medium text-[#242424]">
                {activeOrder?.customers?.name ?? 'Umum'}
              </div>
              {activeOrder?.customers?.phone && (
                <div className="text-xs text-[#77736D]">{activeOrder.customers.phone}</div>
              )}
            </div>
            <div>
              <div className="text-xs text-[#96918A]">Jenis Pesanan</div>
              <div className="font-medium text-[#242424]">
                {getOrderTypeLabel(order.order_type)}
              </div>
            </div>
          </div>

          {order.order_type === 'delivery' && order.address && (
            <div>
              <div className="text-xs text-[#96918A]">Alamat Pengiriman</div>
              <div className="mt-1 whitespace-pre-wrap rounded-md border border-[#E9E6E0] bg-[#F7F6F2] px-3 py-2 text-[#242424]">
                {order.address}
              </div>
            </div>
          )}

          {/* Order Items */}
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#77736D]">
              Rincian Item Pesanan
            </div>
            {isLoading ? (
              <div className="rounded-md border border-[#E9E6E0] px-3 py-4 text-center text-xs text-[#96918A]">
                Memuat rincian item...
              </div>
            ) : isError ? (
              <div className="rounded-md border border-[#E9B4B4] bg-[#FDF2F2] px-3 py-4 text-center text-xs text-[#A32D2C]">
                Gagal memuat rincian pesanan: {error instanceof Error ? error.message : 'Terjadi kesalahan'}
              </div>
            ) : !orderDetail || orderDetail.order_items.length === 0 ? (
              <div className="rounded-md border border-[#E9E6E0] px-3 py-4 text-center text-xs text-[#96918A]">
                Tidak ada item pesanan.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border border-[#E9E6E0]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[#77736D]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Produk</th>
                      <th className="px-2 py-2 text-right font-medium">Qty</th>
                      <th className="px-2 py-2 text-right font-medium">Harga</th>
                      <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9E6E0] bg-white">
                    {orderDetail.order_items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 text-[#242424]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{item.product_name_snapshot}</span>
                            {item.is_promo_item && (
                              <Badge variant="success">GRATIS</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-[#242424]">
                          {item.quantity}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-[#77736D]">
                          {item.is_promo_item ? 'Rp0' : formatIDR(item.unit_price_snapshot)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums text-[#242424]">
                          {item.is_promo_item ? 'GRATIS' : formatIDR(item.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Price Summary */}
          {summary && (
            <div className="space-y-1.5 rounded-lg border border-[#E9E6E0] bg-[#F7F6F2] p-3">
              <div className="flex justify-between text-[#77736D]">
                <span>Subtotal Produk</span>
                <span className="tabular-nums text-[#242424]">
                  {formatIDR(order.subtotal)}
                </span>
              </div>

              {orderDetail?.order_promos && orderDetail.order_promos.length > 0 && (
                <div className="space-y-1">
                  {orderDetail.order_promos.map((promo) => (
                    <div key={promo.id} className="flex justify-between text-xs text-[#2D6A4F]">
                      <span>Promo: {promo.promo_name_snapshot}</span>
                      <span className="tabular-nums">
                        {promo.discount_value > 0
                          ? `-${formatIDR(promo.discount_value)}`
                          : 'Item Gratis'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {summary.shippingFee > 0 && (
                <div className="flex justify-between text-[#77736D]">
                  <span>Biaya Pengiriman</span>
                  <span className="tabular-nums text-[#242424]">
                    {formatIDR(summary.shippingFee)}
                  </span>
                </div>
              )}

              <div className="flex justify-between border-t border-[#E9E6E0] pt-1.5 font-semibold text-[#242424]">
                <span>Total Akhir</span>
                <span className="tabular-nums">{formatIDR(order.total_amount)}</span>
              </div>
            </div>
          )}

          {/* Payments Breakdown */}
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#77736D]">
              Rincian Pembayaran
            </div>
            <div className="space-y-1.5 rounded-lg border border-[#E9E6E0] bg-white p-3">
              {orderDetail?.payments && orderDetail.payments.length > 0 ? (
                <div className="space-y-1">
                  {orderDetail.payments.map((p) => (
                    <div key={p.id} className="flex justify-between text-xs">
                      <span className="text-[#77736D]">
                        {getPaymentMethodLabel(p.payment_method)}
                        <span className="ml-1.5 text-[11px] text-[#96918A]">
                          ({formatDateTime(p.paid_at)})
                        </span>
                      </span>
                      <span className="font-medium tabular-nums text-[#242424]">
                        {formatIDR(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#96918A]">Belum ada riwayat pembayaran.</div>
              )}

              <div className="flex justify-between border-t border-[#E9E6E0] pt-1.5 text-xs font-medium text-[#242424]">
                <span>Sudah Dibayar</span>
                <span className="tabular-nums">{formatIDR(order.paid_amount)}</span>
              </div>

              {summary && summary.remainingAmount > 0 && (
                <div className="flex justify-between text-xs font-semibold text-[#A32D2C]">
                  <span>Sisa Pembayaran</span>
                  <span className="tabular-nums">{formatIDR(summary.remainingAmount)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Notes */}
          {order.notes && (
            <div>
              <div className="text-xs text-[#96918A]">Catatan Khusus</div>
              <div className="mt-1 whitespace-pre-wrap rounded-md border border-[#E9E6E0] bg-[#F7F6F2] px-3 py-2 text-[#242424]">
                {order.notes}
              </div>
            </div>
          )}

          {/* Owner-only Internal Correction History */}
          {isOwner && corrections.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#77736D]">
                Riwayat Koreksi Internal (Khusus Owner)
              </div>
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
                {corrections.map((c: { id: string; correction_type: string; corrected_at: string; reason: string }) => (
                  <div key={c.id} className="border-b border-amber-200/60 pb-1.5 last:border-b-0 last:pb-0">
                    <div className="flex justify-between font-medium text-[#242424]">
                      <span>
                        {c.correction_type === 'edit_completed' ? 'Edit Pesanan Selesai' : 'Pembatalan (Void)'}
                      </span>
                      <span className="text-[#77736D]">{formatDateTime(c.corrected_at)}</span>
                    </div>
                    <div className="text-[#5C5852]">Alasan: {c.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E9E6E0] pt-3">
            {isOwner && (orderDetail?.status ?? order.status) === 'completed' && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => setOwnerActionMode('edit')}
                  disabled={isLoading || !orderDetail}
                >
                  <Pencil className="h-4 w-4" />
                  Edit Pesanan Selesai
                </Button>
                <Button
                  variant="danger"
                  onClick={() => setOwnerActionMode('void')}
                  disabled={isLoading || !orderDetail}
                >
                  <Ban className="h-4 w-4" />
                  Batalkan Pesanan
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={onClose}>
              Tutup
            </Button>
            <Button
              onClick={() => setShowReceipt(true)}
              disabled={isLoading || !orderDetail}
            >
              <Printer className="h-4 w-4" />
              Cetak Struk
            </Button>
          </div>
        </div>
      )}

      <OwnerCompletedOrderModal
        mode={ownerActionMode}
        orderDetail={orderDetail ?? null}
        onClose={() => setOwnerActionMode(null)}
        onSuccess={() => {
          setOwnerActionMode(null);
        }}
      />
    </Modal>
  );
}
