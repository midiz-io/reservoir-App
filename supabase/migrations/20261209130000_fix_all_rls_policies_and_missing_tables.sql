-- Comprehensive idempotent fix for RLS policies, missing tables, and triggers
-- Fixes: "new row violates row-level security policy for table ice_details"
-- and prevents similar RLS errors across center_expenses, app_feature_settings,
-- google_sheet_sync_configs, association_bills, tag_dispatches, and reservoir_pl_stockings.

-- ============================================================================
-- 1. SECURITY DEFINER role helper functions (never hit user_roles RLS recursion)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_employee(_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text IN ('super_admin', 'employee')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_super_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_employee(UUID) TO authenticated;

-- Ensure update_updated_at_column() exists
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 2. Fix user_roles policies cleanly (zero self-recursion)
-- ============================================================================
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_manage_roles_no_recursion" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can manage roles" ON public.user_roles;
DROP POLICY IF EXISTS "users_view_own_roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users can view own roles" ON public.user_roles;

CREATE POLICY "users_view_own_roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "admins_manage_all_roles"
  ON public.user_roles
  FOR ALL
  TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- ============================================================================
-- 3. Fix public.ice_details table, column, RLS policies, grants & triggers
-- ============================================================================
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

CREATE INDEX IF NOT EXISTS idx_ice_details_entry_date ON public.ice_details(entry_date ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_ice_details_bill_no ON public.ice_details(bill_no);
CREATE INDEX IF NOT EXISTS idx_ice_details_sheet_name ON public.ice_details(sheet_name);

GRANT ALL ON TABLE public.ice_details TO authenticated;
ALTER TABLE public.ice_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and employees can view ice_details" ON public.ice_details;
DROP POLICY IF EXISTS "Admins and employees can manage ice_details" ON public.ice_details;
DROP POLICY IF EXISTS "Admins and employees can insert ice_details" ON public.ice_details;
DROP POLICY IF EXISTS "Admins and employees can update ice_details" ON public.ice_details;
DROP POLICY IF EXISTS "Admins and employees can delete ice_details" ON public.ice_details;

CREATE POLICY "Admins and employees can view ice_details"
    ON public.ice_details FOR SELECT TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can insert ice_details"
    ON public.ice_details FOR INSERT TO authenticated
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can update ice_details"
    ON public.ice_details FOR UPDATE TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can delete ice_details"
    ON public.ice_details FOR DELETE TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

DROP TRIGGER IF EXISTS update_ice_details_updated_at ON public.ice_details;
CREATE TRIGGER update_ice_details_updated_at
    BEFORE UPDATE ON public.ice_details
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- 4. Fix public.center_expenses table, RLS policies, grants & triggers
-- ============================================================================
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

CREATE INDEX IF NOT EXISTS idx_center_expenses_location_id ON public.center_expenses(location_id);
CREATE INDEX IF NOT EXISTS idx_center_expenses_entry_date ON public.center_expenses(entry_date DESC);

GRANT ALL ON TABLE public.center_expenses TO authenticated;
ALTER TABLE public.center_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and employees can view center_expenses" ON public.center_expenses;
DROP POLICY IF EXISTS "Admins and employees can manage center_expenses" ON public.center_expenses;
DROP POLICY IF EXISTS "Admins and employees can insert center_expenses" ON public.center_expenses;
DROP POLICY IF EXISTS "Admins and employees can update center_expenses" ON public.center_expenses;
DROP POLICY IF EXISTS "Admins and employees can delete center_expenses" ON public.center_expenses;

CREATE POLICY "Admins and employees can view center_expenses"
    ON public.center_expenses FOR SELECT TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can insert center_expenses"
    ON public.center_expenses FOR INSERT TO authenticated
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can update center_expenses"
    ON public.center_expenses FOR UPDATE TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

CREATE POLICY "Admins and employees can delete center_expenses"
    ON public.center_expenses FOR DELETE TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

DROP TRIGGER IF EXISTS update_center_expenses_updated_at ON public.center_expenses;
CREATE TRIGGER update_center_expenses_updated_at
    BEFORE UPDATE ON public.center_expenses
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- 5. Fix public.app_feature_settings table, RLS policies & seed row
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.app_feature_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON TABLE public.app_feature_settings TO authenticated;
ALTER TABLE public.app_feature_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read app_feature_settings" ON public.app_feature_settings;
DROP POLICY IF EXISTS "Super admins can manage app_feature_settings" ON public.app_feature_settings;

CREATE POLICY "Authenticated users can read app_feature_settings"
    ON public.app_feature_settings FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "Super admins can manage app_feature_settings"
    ON public.app_feature_settings FOR ALL TO authenticated
    USING (public.is_super_admin(auth.uid()))
    WITH CHECK (public.is_super_admin(auth.uid()));

INSERT INTO public.app_feature_settings (setting_key, setting_value)
VALUES (
    'field_officer_bill_entry_access',
    '{"enabled": true, "allowAllOfficers": false, "allowedOfficerNames": ["nimantha", "amal", "neelaka", "isuru"], "allowedEmployeeIds": []}'::jsonb
)
ON CONFLICT (setting_key) DO NOTHING;

DROP TRIGGER IF EXISTS update_app_feature_settings_updated_at ON public.app_feature_settings;
CREATE TRIGGER update_app_feature_settings_updated_at
    BEFORE UPDATE ON public.app_feature_settings
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- 6. Ensure public.google_sheet_sync_configs exists with clean RLS policies
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.google_sheet_sync_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    config_key TEXT UNIQUE NOT NULL DEFAULT 'collection_bills',
    sheet_url TEXT NOT NULL DEFAULT '',
    apps_script_url TEXT NOT NULL DEFAULT '',
    auto_sync_enabled BOOLEAN NOT NULL DEFAULT true,
    last_synced_at TIMESTAMPTZ,
    last_synced_count INTEGER DEFAULT 0,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON TABLE public.google_sheet_sync_configs TO authenticated;
ALTER TABLE public.google_sheet_sync_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view google_sheet_sync_configs" ON public.google_sheet_sync_configs;
DROP POLICY IF EXISTS "Admins and employees can manage google_sheet_sync_configs" ON public.google_sheet_sync_configs;

CREATE POLICY "Authenticated users can view google_sheet_sync_configs"
    ON public.google_sheet_sync_configs FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "Admins and employees can manage google_sheet_sync_configs"
    ON public.google_sheet_sync_configs FOR ALL TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

DROP TRIGGER IF EXISTS update_google_sheet_sync_configs_updated_at ON public.google_sheet_sync_configs;
CREATE TRIGGER update_google_sheet_sync_configs_updated_at
    BEFORE UPDATE ON public.google_sheet_sync_configs
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- 7. Upgrade association_bills, tag_dispatches & reservoir_pl_stockings RLS
--    to use SECURITY DEFINER helpers (prevents any employee/admin RLS errors)
-- ============================================================================
DROP POLICY IF EXISTS "Employees can insert association bills" ON public.association_bills;
CREATE POLICY "Employees can insert association bills"
    ON public.association_bills FOR INSERT TO authenticated
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

DROP POLICY IF EXISTS "Employees can view all association bills" ON public.association_bills;
CREATE POLICY "Employees can view all association bills"
    ON public.association_bills FOR SELECT TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

DROP POLICY IF EXISTS "Super admins and employees can review association bills" ON public.association_bills;
CREATE POLICY "Super admins and employees can review association bills"
    ON public.association_bills FOR UPDATE TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

DROP POLICY IF EXISTS "Admins and employees can manage tag_dispatches" ON public.tag_dispatches;
CREATE POLICY "Admins and employees can manage tag_dispatches"
    ON public.tag_dispatches FOR ALL TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

DROP POLICY IF EXISTS "Admins and employees can manage reservoir_pl_stockings" ON public.reservoir_pl_stockings;
CREATE POLICY "Admins and employees can manage reservoir_pl_stockings"
    ON public.reservoir_pl_stockings FOR ALL TO authenticated
    USING (public.is_admin_or_employee(auth.uid()))
    WITH CHECK (public.is_admin_or_employee(auth.uid()));

-- Ensure employees table also allows employees to read all employees without recursion
DROP POLICY IF EXISTS "Employees can view all employees" ON public.employees;
CREATE POLICY "Employees can view all employees"
    ON public.employees FOR SELECT TO authenticated
    USING (public.is_admin_or_employee(auth.uid()));

-- ============================================================================
-- 8. Enable Realtime safely for ice_details & center_expenses
-- ============================================================================
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ice_details;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.center_expenses;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
