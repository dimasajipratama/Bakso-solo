import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  computeOrderSummary,
  getOrderTypeLabel,
  getPaymentMethodLabel,
  getPaymentStatus,
} from '@/features/orders/orderReceiptUtils';
import { ThermalReceiptPreview } from '@/features/orders/ThermalReceiptPreview';
import type { OrderDetail } from '@/types/database';

describe('orderReceiptUtils', () => {
  it('formats order types and payment methods', () => {
    expect(getOrderTypeLabel('delivery')).toBe('Delivery');
    expect(getOrderTypeLabel('pickup')).toBe('Pickup');
    expect(getOrderTypeLabel('dine_in')).toBe('Dine-in');

    expect(getPaymentMethodLabel('cash')).toBe('Tunai');
    expect(getPaymentMethodLabel('qris')).toBe('QRIS');
    expect(getPaymentMethodLabel('bank_transfer')).toBe('Transfer Bank');
  });

  it('computes payment status accurately', () => {
    expect(getPaymentStatus(35000, 35000).label).toBe('Lunas');
    expect(getPaymentStatus(35000, 15000).label).toBe('Sebagian');
    expect(getPaymentStatus(35000, 0).label).toBe('Belum Lunas');
  });

  it('computes promo discount, shipping fee, and remaining amount', () => {
    const summary = computeOrderSummary({
      subtotal: 35000,
      total_amount: 35000,
      paid_amount: 20000,
      order_promos: [
        {
          id: 'op-1',
          business_id: 'b-1',
          order_id: 'o-1',
          promo_id: 'p-1',
          promo_name_snapshot: 'Beli 2 Gratis 1 Es Teh',
          free_product_id: 'prod-2',
          free_product_name_snapshot: 'Es Teh',
          free_quantity: 1,
          discount_value: 0,
        },
      ],
    });
    expect(summary.promoDiscount).toBe(0);
    expect(summary.shippingFee).toBe(0);
    expect(summary.remainingAmount).toBe(15000);
  });
});

describe('ThermalReceiptPreview', () => {
  const sampleOrder: OrderDetail = {
    id: 'ord-1',
    business_id: 'biz-1',
    order_number: 'ORD-20261218-053638-e4a2',
    customer_id: 'cust-1',
    status: 'completed',
    order_type: 'delivery',
    address: 'Jl. Merdeka No. 10',
    subtotal: 35000,
    total_amount: 35000,
    paid_amount: 20000,
    total_cogs: 18000,
    notes: 'Tanpa sambal',
    stock_deducted: true,
    stock_override_used: false,
    created_at: '2026-12-18T05:36:38Z',
    completed_at: '2026-12-18T05:40:00Z',
    customers: { name: 'Budi', phone: '08123456789' },
    order_items: [
      {
        id: 'item-1',
        business_id: 'biz-1',
        order_id: 'ord-1',
        product_id: 'p-1',
        product_name_snapshot: 'Bakso Solo',
        unit_price_snapshot: 15000,
        quantity: 2,
        line_total: 30000,
        is_promo_item: false,
        promo_id: null,
      },
      {
        id: 'item-2',
        business_id: 'biz-1',
        order_id: 'ord-1',
        product_id: 'p-2',
        product_name_snapshot: 'Es Teh',
        unit_price_snapshot: 0,
        quantity: 1,
        line_total: 0,
        is_promo_item: true,
        promo_id: 'promo-1',
      },
    ],
    order_promos: [
      {
        id: 'op-1',
        business_id: 'biz-1',
        order_id: 'ord-1',
        promo_id: 'promo-1',
        promo_name_snapshot: 'Gratis Es Teh',
        free_product_id: 'p-2',
        free_product_name_snapshot: 'Es Teh',
        free_quantity: 1,
        discount_value: 0,
      },
    ],
    payments: [
      {
        id: 'pay-1',
        business_id: 'biz-1',
        order_id: 'ord-1',
        payment_method: 'qris',
        amount: 20000,
        status: 'verified',
        reference_number: null,
        paid_at: '2026-12-18T05:37:00Z',
        created_at: '2026-12-18T05:37:00Z',
      },
    ],
  };

  it('renders receipt details, free promo item, and switches 58mm/80mm paper size', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(
      <ThermalReceiptPreview
        order={sampleOrder}
        business={{
          id: 'biz-1',
          name: 'Bakso Solo Pojok Umah',
          address: 'Jl. Pojok No. 1',
          phone: '08111222333',
        }}
        onBack={() => {}}
      />,
    );

    expect(screen.getByText('Bakso Solo Pojok Umah')).toBeInTheDocument();
    expect(screen.getByText('ORD-20261218-053638-e4a2')).toBeInTheDocument();
    expect(screen.getByText('Bakso Solo')).toBeInTheDocument();
    expect(screen.getByText(/Es Teh \[GRATIS\]/)).toBeInTheDocument();
    expect(screen.getByText('Terima kasih telah memesan!')).toBeInTheDocument();

    const printArea = document.getElementById('thermal-receipt-print-area');
    expect(printArea).toHaveAttribute('data-paper-size', '58mm');

    fireEvent.click(screen.getByRole('button', { name: '80mm' }));
    expect(printArea).toHaveAttribute('data-paper-size', '80mm');

    fireEvent.click(screen.getByRole('button', { name: /Cetak \/ Simpan PDF/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});
