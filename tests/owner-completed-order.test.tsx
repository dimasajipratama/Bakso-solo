import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderDetailModal } from '@/features/orders/OrderDetailModal';
import type { AppRole, Order } from '@/types/database';

let mockRole: AppRole | null = 'owner';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    businessId: 'biz-1',
    role: mockRole,
    hasPermission: () => true,
  }),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: async () => ({ data: { ...baseOrder, customers: null }, error: null }),
            order: () => ({
              order: () => ({
                order: async () => ({ data: [], error: null }),
                then: undefined,
              }),
              then: undefined,
            }),
          }),
          single: async () => ({ data: { id: 'biz-1', name: 'Bakso', address: null, phone: null }, error: null }),
        }),
      }),
    }),
    rpc: vi.fn(),
  },
}));

const baseOrder: Order = {
  id: 'order-1',
  business_id: 'biz-1',
  order_number: 'ORD-001',
  customer_id: null,
  order_type: 'dine_in',
  delivery_address: null,
  status: 'completed',
  subtotal: 50000,
  discount_amount: 0,
  total_amount: 50000,
  paid_amount: 50000,
  total_cogs: 20000,
  notes: null,
  stock_deducted: true,
  created_by: 'user-1',
  completed_by: 'user-1',
  completed_at: '2026-12-18T10:00:00Z',
  cancelled_by: null,
  cancelled_at: null,
  cancel_reason: null,
  created_at: '2026-12-18T09:00:00Z',
  updated_at: '2026-12-18T10:00:00Z',
};

function renderModal(order: Order) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <OrderDetailModal
        order={order}
        onClose={vi.fn()}
        statusVariant={() => 'success'}
      />
    </QueryClientProvider>
  );
}

describe('Owner-Only Completed Order Management UI', () => {
  beforeEach(() => {
    mockRole = 'owner';
  });

  it('shows Edit and Batalkan buttons for Owner on completed order', () => {
    mockRole = 'owner';
    renderModal(baseOrder);
    expect(screen.getByRole('button', { name: /Edit Pesanan Selesai/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Batalkan Pesanan/i })).toBeInTheDocument();
  });

  it('hides Edit and Batalkan buttons for Admin on completed order', () => {
    mockRole = 'admin';
    renderModal(baseOrder);
    expect(screen.queryByRole('button', { name: /Edit Pesanan Selesai/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan Pesanan/i })).not.toBeInTheDocument();
  });

  it('hides Edit and Batalkan buttons for PIC on completed order', () => {
    mockRole = 'pic';
    renderModal(baseOrder);
    expect(screen.queryByRole('button', { name: /Edit Pesanan Selesai/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan Pesanan/i })).not.toBeInTheDocument();
  });

  it('hides Edit and Batalkan buttons for Owner on non-completed order', () => {
    mockRole = 'owner';
    renderModal({ ...baseOrder, status: 'pending' });
    expect(screen.queryByRole('button', { name: /Edit Pesanan Selesai/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan Pesanan/i })).not.toBeInTheDocument();
  });
});
