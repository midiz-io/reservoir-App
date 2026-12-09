-- 1. Ensure ice_details table has sheet_name column for separate Nimantha / Tharaka sheets
CREATE TABLE IF NOT EXISTS public.ice_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date DATE NOT NULL,
    boxes INTEGER NOT NULL DEFAULT 0 CHECK (boxes >= 0),
    ice_cubes NUMERIC NOT NULL DEFAULT 0 CHECK (ice_cubes >= 0),
    unit_rate NUMERIC NOT NULL DEFAULT 570 CHECK (unit_rate >= 0),
    bill_no TEXT NOT NULL DEFAULT '',
    bill_amount NUMERIC NOT NULL DEFAULT 0 CHECK (bill_amount >= 0),
    payment_ref TEXT,
    paid_amount NUMERIC NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    paid_date DATE,
    driver_name TEXT,
    sheet_name TEXT NOT NULL DEFAULT 'Nimantha',
    location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ice_details
    ADD COLUMN IF NOT EXISTS sheet_name TEXT NOT NULL DEFAULT 'Nimantha';

CREATE INDEX IF NOT EXISTS idx_ice_details_sheet_name ON public.ice_details(sheet_name);

-- 2. Allow field officers (employee role) to insert association bills during training period
DROP POLICY IF EXISTS "Employees can insert association bills" ON public.association_bills;
CREATE POLICY "Employees can insert association bills"
    ON public.association_bills
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) = 'employee'
    );

-- 3. App feature settings table (e.g. toggling Field Officer temporary Bill Entry access)
CREATE TABLE IF NOT EXISTS public.app_feature_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_feature_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read app_feature_settings" ON public.app_feature_settings;
CREATE POLICY "Authenticated users can read app_feature_settings"
    ON public.app_feature_settings
    FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Super admins can manage app_feature_settings" ON public.app_feature_settings;
CREATE POLICY "Super admins can manage app_feature_settings"
    ON public.app_feature_settings
    FOR ALL
    TO authenticated
    USING (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) = 'super_admin'
    )
    WITH CHECK (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) = 'super_admin'
    );

INSERT INTO public.app_feature_settings (setting_key, setting_value)
VALUES (
    'field_officer_bill_entry_access',
    '{"enabled": true, "allowAllOfficers": false, "allowedOfficerNames": ["nimantha", "amal", "neelaka", "isuru"], "allowedEmployeeIds": []}'::jsonb
)
ON CONFLICT (setting_key) DO NOTHING;

-- 4. Center Expenses table with location_id for center-wise expense sheets
CREATE TABLE IF NOT EXISTS public.center_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date DATE NOT NULL,
    location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
    balance NUMERIC NOT NULL DEFAULT 0,
    transfer1 NUMERIC NOT NULL DEFAULT 0,
    transfer2 NUMERIC NOT NULL DEFAULT 0,
    transfer3 NUMERIC NOT NULL DEFAULT 0,
    ice_quantity NUMERIC NOT NULL DEFAULT 0,
    ice NUMERIC NOT NULL DEFAULT 0,
    fuel NUMERIC NOT NULL DEFAULT 0,
    mileage NUMERIC NOT NULL DEFAULT 0,
    food NUMERIC NOT NULL DEFAULT 0,
    other_ops NUMERIC NOT NULL DEFAULT 0,
    purchasing_kg NUMERIC NOT NULL DEFAULT 0,
    purchasing_center NUMERIC NOT NULL DEFAULT 0,
    other_purchasing NUMERIC NOT NULL DEFAULT 0,
    capital NUMERIC NOT NULL DEFAULT 0,
    spending NUMERIC NOT NULL DEFAULT 0,
    remainder NUMERIC NOT NULL DEFAULT 0,
    receipts JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.center_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and employees can view center_expenses" ON public.center_expenses;
CREATE POLICY "Admins and employees can view center_expenses"
    ON public.center_expenses
    FOR SELECT
    TO authenticated
    USING (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) IN ('super_admin', 'employee')
    );

DROP POLICY IF EXISTS "Admins and employees can manage center_expenses" ON public.center_expenses;
CREATE POLICY "Admins and employees can manage center_expenses"
    ON public.center_expenses
    FOR ALL
    TO authenticated
    USING (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) IN ('super_admin', 'employee')
    )
    WITH CHECK (
        (SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() LIMIT 1) IN ('super_admin', 'employee')
    );

CREATE INDEX IF NOT EXISTS idx_center_expenses_location_id ON public.center_expenses(location_id);
CREATE INDEX IF NOT EXISTS idx_center_expenses_entry_date ON public.center_expenses(entry_date DESC);

DROP TRIGGER IF EXISTS update_center_expenses_updated_at ON public.center_expenses;
CREATE TRIGGER update_center_expenses_updated_at
    BEFORE UPDATE ON public.center_expenses
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_app_feature_settings_updated_at ON public.app_feature_settings;
CREATE TRIGGER update_app_feature_settings_updated_at
    BEFORE UPDATE ON public.app_feature_settings
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

NOTIFY pgrst, 'reload schema';
