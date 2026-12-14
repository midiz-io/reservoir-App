-- Create expense_bills table for Field Officers / Bill Entry to submit Ice, Commission, Fuel, Food, etc. bills with photos
-- and add commission column to center_expenses so Center Expenses auto-fills center-wise.

-- 1. Add commission column to center_expenses if missing
ALTER TABLE IF EXISTS public.center_expenses
    ADD COLUMN IF NOT EXISTS commission NUMERIC NOT NULL DEFAULT 0;

-- 2. Create expense_bills table
CREATE TABLE IF NOT EXISTS public.expense_bills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date DATE NOT NULL,
    location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
    field_officer_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    bill_type TEXT NOT NULL DEFAULT 'Bill',
    amount NUMERIC NOT NULL DEFAULT 0 CHECK (amount >= 0),
    ice_quantity NUMERIC NOT NULL DEFAULT 0 CHECK (ice_quantity >= 0),
    bill_no TEXT,
    notes TEXT,
    photo_url TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_bills_entry_date ON public.expense_bills(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_expense_bills_location_id ON public.expense_bills(location_id);
CREATE INDEX IF NOT EXISTS idx_expense_bills_category ON public.expense_bills(category);

GRANT ALL ON TABLE public.expense_bills TO authenticated;
ALTER TABLE public.expense_bills ENABLE ROW LEVEL SECURITY;

-- Helper check: super_admin, employee, or fisheries_association can submit & view expense bills
CREATE OR REPLACE FUNCTION public.can_access_expense_bills(_user_id UUID)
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
      AND role::text IN ('super_admin', 'employee', 'fisheries_association')
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_access_expense_bills(UUID) TO authenticated;

DROP POLICY IF EXISTS "Authorized users can view expense_bills" ON public.expense_bills;
DROP POLICY IF EXISTS "Authorized users can insert expense_bills" ON public.expense_bills;
DROP POLICY IF EXISTS "Admins and employees can update expense_bills" ON public.expense_bills;
DROP POLICY IF EXISTS "Admins and employees can delete expense_bills" ON public.expense_bills;

CREATE POLICY "Authorized users can view expense_bills"
    ON public.expense_bills FOR SELECT TO authenticated
    USING (public.can_access_expense_bills(auth.uid()));

CREATE POLICY "Authorized users can insert expense_bills"
    ON public.expense_bills FOR INSERT TO authenticated
    WITH CHECK (public.can_access_expense_bills(auth.uid()));

CREATE POLICY "Admins and employees can update expense_bills"
    ON public.expense_bills FOR UPDATE TO authenticated
    USING (public.can_access_expense_bills(auth.uid()))
    WITH CHECK (public.can_access_expense_bills(auth.uid()));

CREATE POLICY "Admins and employees can delete expense_bills"
    ON public.expense_bills FOR DELETE TO authenticated
    USING (public.can_access_expense_bills(auth.uid()));

DROP TRIGGER IF EXISTS update_expense_bills_updated_at ON public.expense_bills;
CREATE TRIGGER update_expense_bills_updated_at
    BEFORE UPDATE ON public.expense_bills
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.expense_bills;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
