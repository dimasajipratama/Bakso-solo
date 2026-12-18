import { useState } from 'react';
import { Printer, ArrowLeft } from 'lucide-react';
import { formatDateTime, formatIDR } from '@/lib/format';
import type { BusinessInfo, OrderDetail } from '@/types/database';
import { Button } from '@/components/ui';
import {
  computeOrderSummary,
  getOrderTypeLabel,
  getPaymentMethodLabel,
  type PaperSize,
} from './orderReceiptUtils';

interface ThermalReceiptPreviewProps {
  order: OrderDetail;
  business: BusinessInfo | null;
  onBack: () => void;
}

export function ThermalReceiptPreview({
  order,
  business,
  onBack,
}: ThermalReceiptPreviewProps) {
  const [paperSize, setPaperSize] = useState<PaperSize>('58mm');
  const { promoDiscount, shippingFee, remainingAmount } = computeOrderSummary(order);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* Controls (hidden when printing) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E6E0] pb-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[#77736D]">Ukuran Kertas:</span>
          {(['58mm', '80mm'] as const).map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => setPaperSize(size)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                paperSize === size
                  ? 'bg-[#242424] text-white'
                  : 'border border-[#D8D3CA] bg-white text-[#242424] hover:bg-[#F1EFEA]'
              }`}
            >
              {size}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-[#96918A]">
          Preview hitam-putih hemat tinta
        </div>
      </div>

      {/* Scrollable Preview Container */}
      <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-[#E9E6E0] bg-[#F1EFEA] p-4">
        <div
          id="thermal-receipt-print-area"
          data-paper-size={paperSize}
          className={`mx-auto bg-white p-3 font-mono text-black shadow-sm ${
            paperSize === '58mm' ? 'w-[220px] text-[11px]' : 'w-[302px] text-[12px]'
          } leading-snug`}
        >
          {/* Business Header */}
          <div className="text-center">
            <div className="font-bold uppercase tracking-wide">
              {business?.name || 'Bakso Solo Pojok Umah'}
            </div>
            {business?.address && (
              <div className="mt-0.5 break-words text-[10px]">{business.address}</div>
            )}
            {business?.phone && (
              <div className="text-[10px]">Telp: {business.phone}</div>
            )}
          </div>

          <div className="my-2 border-t border-dashed border-black" />

          {/* Invoice & Order Meta */}
          <div className="space-y-0.5 text-[10px]">
            <div className="flex justify-between gap-2">
              <span>No:</span>
              <span className="break-all text-right font-semibold">{order.order_number}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Waktu:</span>
              <span className="text-right">{formatDateTime(order.created_at)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Jenis:</span>
              <span className="text-right font-semibold">
                {getOrderTypeLabel(order.order_type)}
              </span>
            </div>
            {order.customers?.name && (
              <div className="flex justify-between gap-2">
                <span>Pelanggan:</span>
                <span className="break-words text-right">{order.customers.name}</span>
              </div>
            )}
            {order.customers?.phone && (
              <div className="flex justify-between gap-2">
                <span>Telepon:</span>
                <span className="text-right">{order.customers.phone}</span>
              </div>
            )}
            {order.order_type === 'delivery' && order.address && (
              <div className="pt-0.5">
                <span>Alamat: </span>
                <span className="break-words">{order.address}</span>
              </div>
            )}
          </div>

          <div className="my-2 border-t border-dashed border-black" />

          {/* Items */}
          <div className="space-y-1.5">
            {(order.order_items ?? []).map((item) => (
              <div key={item.id} className="space-y-0.5">
                <div className="flex items-start justify-between gap-1 font-medium">
                  <span className="break-words">
                    {item.product_name_snapshot}
                    {item.is_promo_item ? ' [GRATIS]' : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pl-2 text-[10px]">
                  <span>
                    {item.quantity} x {item.is_promo_item ? 'Rp0' : formatIDR(item.unit_price_snapshot)}
                  </span>
                  <span className="tabular-nums font-semibold">
                    {item.is_promo_item ? 'GRATIS' : formatIDR(item.line_total)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="my-2 border-t border-dashed border-black" />

          {/* Totals */}
          <div className="space-y-0.5">
            <div className="flex justify-between gap-2">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatIDR(order.subtotal)}</span>
            </div>

            {order.order_promos && order.order_promos.length > 0 && (
              <div className="space-y-0.5">
                {order.order_promos.map((promo) => (
                  <div key={promo.id} className="flex justify-between gap-2 text-[10px]">
                    <span className="break-words">Promo: {promo.promo_name_snapshot}</span>
                    <span className="tabular-nums">
                      {promo.discount_value > 0 ? `-${formatIDR(promo.discount_value)}` : 'GRATIS ITEM'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {promoDiscount > 0 && (!order.order_promos || order.order_promos.length === 0) && (
              <div className="flex justify-between gap-2">
                <span>Diskon</span>
                <span className="tabular-nums">-{formatIDR(promoDiscount)}</span>
              </div>
            )}

            {shippingFee > 0 && (
              <div className="flex justify-between gap-2">
                <span>Biaya Kirim</span>
                <span className="tabular-nums">{formatIDR(shippingFee)}</span>
              </div>
            )}

            <div className="flex justify-between gap-2 border-t border-dashed border-black pt-1 font-bold">
              <span>TOTAL</span>
              <span className="tabular-nums">{formatIDR(order.total_amount)}</span>
            </div>
          </div>

          {/* Payments */}
          <div className="my-2 border-t border-dashed border-black" />
          <div className="space-y-0.5 text-[10px]">
            <div className="font-semibold">Pembayaran:</div>
            {order.payments && order.payments.length > 0 ? (
              order.payments.map((p) => (
                <div key={p.id} className="flex justify-between gap-2">
                  <span>{getPaymentMethodLabel(p.payment_method)}</span>
                  <span className="tabular-nums">{formatIDR(p.amount)}</span>
                </div>
              ))
            ) : (
              <div className="flex justify-between gap-2">
                <span>Dibayar</span>
                <span className="tabular-nums">{formatIDR(order.paid_amount)}</span>
              </div>
            )}

            {remainingAmount > 0 && (
              <div className="flex justify-between gap-2 pt-0.5 font-bold">
                <span>Sisa Pembayaran</span>
                <span className="tabular-nums">{formatIDR(remainingAmount)}</span>
              </div>
            )}
          </div>

          {/* Notes */}
          {order.notes && (
            <>
              <div className="my-2 border-t border-dashed border-black" />
              <div className="break-words text-[10px]">
                <span className="font-semibold">Catatan: </span>
                {order.notes}
              </div>
            </>
          )}

          <div className="my-2 border-t border-dashed border-black" />
          <div className="text-center text-[10px] font-medium">
            Terima kasih telah memesan!
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button variant="secondary" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </Button>
        <Button onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          Cetak / Simpan PDF
        </Button>
      </div>
    </div>
  );
}
