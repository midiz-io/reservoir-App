-- 1. Seed default module access restrictions in app_feature_settings
CREATE TABLE IF NOT EXISTS public.app_feature_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_feature_settings (setting_key, setting_value)
VALUES (
    'module_access_restrictions',
    '{
      "restrictCenterExpensesToOwnCenter": true,
      "restrictTagTrackingToOwnCenter": true,
      "restrictIceDetailsAccess": true,
      "iceDetailsAllowedOfficers": ["nimantha", "tharaka"],
      "restrictReservoirBreakdownToOwnCenter": true
    }'::jsonb
)
ON CONFLICT (setting_key) DO NOTHING;

-- 2. Direct Payments table (Admin payouts to Center Managers with Payment Successful tracking)
CREATE TABLE IF NOT EXISTS public.direct_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_date DATE NOT NULL,
    location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
    manager_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    manager_name TEXT NOT NULL DEFAULT '',
    transfer_slot TEXT NOT NULL DEFAULT 'transfer1' CHECK (transfer_slot IN ('transfer1', 'transfer2', 'transfer3')),
    amount NUMERIC NOT NULL DEFAULT 0 CHECK (amount >= 0),
    reference_no TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
    paid_at TIMESTAMPTZ,
    paid_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_direct_payments_date ON public.direct_payments(payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_direct_payments_location ON public.direct_payments(location_id);
CREATE INDEX IF NOT EXISTS idx_direct_payments_manager ON public.direct_payments(manager_employee_id);
CREATE INDEX IF NOT EXISTS idx_direct_payments_status ON public.direct_payments(status);

GRANT ALL ON TABLE public.direct_payments TO authenticated;
ALTER TABLE public.direct_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admins can view direct_payments" ON public.direct_payments;
DROP POLICY IF EXISTS "Super admins can manage direct_payments" ON public.direct_payments;

CREATE POLICY "Super admins can view direct_payments"
    ON public.direct_payments FOR SELECT TO authenticated
    USING (public.is_super_admin(auth.uid()));

CREATE POLICY "Super admins can manage direct_payments"
    ON public.direct_payments FOR ALL TO authenticated
    USING (public.is_super_admin(auth.uid()))
    WITH CHECK (public.is_super_admin(auth.uid()));

DROP TRIGGER IF EXISTS update_direct_payments_updated_at ON public.direct_payments;
CREATE TRIGGER update_direct_payments_updated_at
    BEFORE UPDATE ON public.direct_payments
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Monthly Opening Balances for Direct Payments ledger (per Center / Month)
CREATE TABLE IF NOT EXISTS public.direct_payment_balances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_key TEXT UNIQUE NOT NULL,
    month_key TEXT NOT NULL,
    location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
    manager_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    opening_balance NUMERIC NOT NULL DEFAULT 0,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON TABLE public.direct_payment_balances TO authenticated;
ALTER TABLE public.direct_payment_balances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admins can manage direct_payment_balances" ON public.direct_payment_balances;
CREATE POLICY "Super admins can manage direct_payment_balances"
    ON public.direct_payment_balances FOR ALL TO authenticated
    USING (public.is_super_admin(auth.uid()))
    WITH CHECK (public.is_super_admin(auth.uid()));

DROP TRIGGER IF EXISTS update_direct_payment_balances_updated_at ON public.direct_payment_balances;
CREATE TRIGGER update_direct_payment_balances_updated_at
    BEFORE UPDATE ON public.direct_payment_balances
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_payments;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
