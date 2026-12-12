-- Fix employee delete foreign key constraint error:
-- "update or delete on table employees violates foreign key constraint association_bills_field_officer_employee_id_fkey on table association_bills"
--
-- Strategy:
-- 1. Make association_bills.field_officer_employee_id nullable and change FK to ON DELETE SET NULL
--    so deleting an employee NEVER fails and NEVER deletes historical bills.
-- 2. Add a SECURITY DEFINER RPC admin_delete_or_merge_employee() so super_admins can optionally
--    reassign all bills, tag dispatches, and data entries to another officer before deleting a duplicate.

-- 1. Allow NULL on association_bills.field_officer_employee_id and switch FK from RESTRICT -> SET NULL
ALTER TABLE public.association_bills
  ALTER COLUMN field_officer_employee_id DROP NOT NULL;

ALTER TABLE public.association_bills
  DROP CONSTRAINT IF EXISTS association_bills_field_officer_employee_id_fkey;

ALTER TABLE public.association_bills
  ADD CONSTRAINT association_bills_field_officer_employee_id_fkey
  FOREIGN KEY (field_officer_employee_id)
  REFERENCES public.employees(id)
  ON DELETE SET NULL;

-- Ensure tag_dispatches FK also uses ON DELETE SET NULL (defensive)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tag_dispatches'
  ) THEN
    ALTER TABLE public.tag_dispatches
      DROP CONSTRAINT IF EXISTS tag_dispatches_field_officer_employee_id_fkey;
    ALTER TABLE public.tag_dispatches
      ADD CONSTRAINT tag_dispatches_field_officer_employee_id_fkey
      FOREIGN KEY (field_officer_employee_id)
      REFERENCES public.employees(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 2. Safe Admin RPC to reassign linked records (optional) and delete an employee
CREATE OR REPLACE FUNCTION public.admin_delete_or_merge_employee(
  _employee_id UUID,
  _reassign_to_employee_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_bills_updated INTEGER := 0;
  v_tags_updated INTEGER := 0;
  v_entries_updated INTEGER := 0;
BEGIN
  -- Only super_admin may delete employees
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role::text = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Only super admins can delete employees.';
  END IF;

  IF _reassign_to_employee_id IS NOT NULL AND _reassign_to_employee_id = _employee_id THEN
    RAISE EXCEPTION 'Cannot reassign records to the same employee being deleted.';
  END IF;

  SELECT user_id INTO v_user_id
  FROM public.employees
  WHERE id = _employee_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found.';
  END IF;

  IF _reassign_to_employee_id IS NOT NULL THEN
    -- Reassign bills to target employee
    UPDATE public.association_bills
    SET field_officer_employee_id = _reassign_to_employee_id
    WHERE field_officer_employee_id = _employee_id;
    GET DIAGNOSTICS v_bills_updated = ROW_COUNT;

    -- Reassign tag dispatches if table exists
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'tag_dispatches'
    ) THEN
      UPDATE public.tag_dispatches
      SET field_officer_employee_id = _reassign_to_employee_id
      WHERE field_officer_employee_id = _employee_id;
      GET DIAGNOSTICS v_tags_updated = ROW_COUNT;
    END IF;

    -- Reassign data entries
    UPDATE public.data_entries
    SET employee_id = _reassign_to_employee_id
    WHERE employee_id = _employee_id;
    GET DIAGNOSTICS v_entries_updated = ROW_COUNT;
  ELSE
    -- Unlink bills safely while keeping bill history intact
    UPDATE public.association_bills
    SET field_officer_employee_id = NULL
    WHERE field_officer_employee_id = _employee_id;
    GET DIAGNOSTICS v_bills_updated = ROW_COUNT;
  END IF;

  DELETE FROM public.employees WHERE id = _employee_id;

  RETURN jsonb_build_object(
    'deleted_employee_id', _employee_id,
    'user_id', v_user_id,
    'bills_updated', v_bills_updated,
    'tags_updated', v_tags_updated,
    'entries_updated', v_entries_updated
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_or_merge_employee(UUID, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
