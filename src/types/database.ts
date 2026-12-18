export type AppRole = 'owner' | 'admin' | 'pic';
export type OrderStatus = 'draft' | 'pending' | 'processing' | 'completed' | 'cancelled';
export type PaymentMethod = 'cash' | 'qris' | 'bank_transfer';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
}

export interface BusinessMember {
  id: string;
  business_id: string;
  user_id: string;
  role: AppRole;
  is_active: boolean;
  businesses?: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface ProductCategory {
  id: string;
  business_id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface Product {
  id: string;
  business_id: string;
  category_id: string | null;
  sku: string;
  name: string;
  description: string | null;
  selling_price: number;
  image_url: string | null;
  is_active: boolean;
  product_categories?: { name: string } | null;
}

export interface Ingredient {
  id: string;
  business_id: string;
  sku: string;
  name: string;
  base_unit_id: string;
  min_stock: number;
  is_active: boolean;
  units?: { code: string; name: string };
  inventory_balances?: {
    quantity_on_hand: number;
    average_cost: number;
    total_value: number;
  }[];
}

export type OrderType = 'dine_in' | 'pickup' | 'delivery';

export interface Order {
  id: string;
  business_id: string;
  order_number: string;
  customer_id: string | null;
  status: OrderStatus;
  order_type: OrderType;
  address: string | null;
  subtotal: number;
  total_amount: number;
  paid_amount: number;
  total_cogs: number;
  notes: string | null;
  stock_deducted: boolean;
  stock_override_used: boolean;
  created_at: string;
  processing_started_at?: string | null;
  processing_duration_seconds?: number;
  completed_at: string | null;
  customers?: { name: string; phone?: string | null } | null;
}

export interface OrderItem {
  id: string;
  business_id: string;
  order_id: string;
  product_id: string;
  product_name_snapshot: string;
  unit_price_snapshot: number;
  quantity: number;
  line_total: number;
  is_promo_item: boolean;
  promo_id: string | null;
}

export interface OrderPromo {
  id: string;
  business_id: string;
  order_id: string;
  promo_id: string;
  promo_name_snapshot: string;
  free_product_id: string;
  free_product_name_snapshot: string;
  free_quantity: number;
  discount_value: number;
}

export interface Payment {
  id: string;
  business_id: string;
  order_id: string;
  payment_method: PaymentMethod;
  amount: number;
  status: string;
  reference_number: string | null;
  paid_at: string;
  created_at: string;
}

export interface BusinessInfo {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

export interface OrderDetail extends Order {
  order_items: OrderItem[];
  order_promos: OrderPromo[];
  payments: Payment[];
}

export interface CashSession {
  id: string;
  business_id: string;
  pic_user_id: string;
  operational_date?: string;
  status: 'open' | 'closed';
  opening_cash: number;
  cash_in_total: number;
  cash_out_total: number;
  expected_cash: number;
  physical_cash_count: number | null;
  discrepancy: number | null;
  opened_at: string;
  closed_at: string | null;
  closed_by?: string | null;
  profiles?: { full_name: string } | null;
}

export interface FinancialTransaction {
  id: string;
  business_id: string;
  tx_number: string;
  tx_type: 'income' | 'expense';
  category_id: string | null;
  payment_method: PaymentMethod;
  amount: number;
  tx_date: string;
  description: string | null;
  status: 'active' | 'voided';
  is_sudden_expense: boolean;
  item_name: string | null;
  vendor_name: string | null;
  notes: string | null;
  cash_session_id: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
  created_at: string;
  financial_categories?: { name: string } | null;
}
