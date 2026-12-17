-- 00008_financial_integration.sql
-- Financial Categories & Financial Transactions (Income / Expense)

CREATE TABLE public.financial_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tx_type public.financial_tx_type NOT NULL,
  account_id UUID NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, name, tx_type),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, account_id) REFERENCES public.accounts(business_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  tx_number TEXT NOT NULL,
  tx_type public.financial_tx_type NOT NULL,
  category_id UUID NOT NULL,
  payment_method public.payment_method NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  tx_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL,
  proof_url TEXT,
  journal_entry_id UUID,
  idempotency_key TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, tx_number),
  UNIQUE (business_id, idempotency_key),
  FOREIGN KEY (business_id, category_id) REFERENCES public.financial_categories(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, journal_entry_id) REFERENCES public.journal_entries(business_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_financial_transactions_date ON public.financial_transactions(business_id, tx_date DESC);
