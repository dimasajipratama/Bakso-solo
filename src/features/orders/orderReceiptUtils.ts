import type { OrderDetail, OrderType, PaymentMethod } from '@/types/database';

export type PaperSize = '58mm' | '80mm';

export function getOrderTypeLabel(orderType: OrderType | string | null | undefined): string {
  if (orderType === 'delivery') return 'Delivery';
  if (orderType === 'pickup') return 'Pickup';
  return 'Dine-in';
}

export function getPaymentMethodLabel(method: PaymentMethod | string): string {
  if (method === 'cash') return 'Tunai';
  if (method === 'qris') return 'QRIS';
  if (method === 'bank_transfer') return 'Transfer Bank';
  return method;
}

export function getPaymentStatus(
  totalAmount: number,
  paidAmount: number,
): { label: 'Lunas' | 'Sebagian' | 'Belum Lunas'; variant: 'success' | 'warning' | 'danger' } {
  if (paidAmount >= totalAmount && totalAmount >= 0) {
    return { label: 'Lunas', variant: 'success' };
  }
  if (paidAmount > 0) {
    return { label: 'Sebagian', variant: 'warning' };
  }
  return { label: 'Belum Lunas', variant: 'danger' };
}

export function computeOrderSummary(order: Pick<OrderDetail, 'subtotal' | 'total_amount' | 'paid_amount' | 'order_promos'>) {
  const promoDiscount = (order.order_promos ?? []).reduce(
    (sum, promo) => sum + Number(promo.discount_value || 0),
    0,
  );
  const netAfterDiscount = Math.max(0, Number(order.subtotal) - promoDiscount);
  const shippingFee = Math.max(0, Number(order.total_amount) - netAfterDiscount);
  const remainingAmount = Math.max(0, Number(order.total_amount) - Number(order.paid_amount));

  return {
    promoDiscount,
    shippingFee,
    remainingAmount,
  };
}
