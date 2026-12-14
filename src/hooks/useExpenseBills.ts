import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { isMissingTableError } from '@/hooks/useIceDetails';

const db = supabase as any;
const LOCAL_STORAGE_KEY = 'reservoir_watch_expense_bills_v1';

export const EXPENSE_BILL_CATEGORIES = [
  'Ice',
  'Commission',
  'Fuel',
  'Vehicle / Transport',
  'Food',
  'Other',
] as const;

export type ExpenseBillCategory = (typeof EXPENSE_BILL_CATEGORIES)[number];

export interface ExpenseBillRecord {
  id: string;
  entry_date: string;
  location_id: string | null;
  location_name?: string | null;
  field_officer_employee_id: string | null;
  field_officer_name?: string | null;
  category: ExpenseBillCategory | string;
  bill_type: 'Bill' | 'Receipt' | string;
  amount: number;
  ice_quantity: number;
  bill_no: string | null;
  notes: string | null;
  photo_url: string | null;
  created_by: string | null;
  created_at?: string;
  locations?: { name: string } | null;
  employees?: { full_name: string } | null;
}

export type ExpenseBillInsert = Omit<
  ExpenseBillRecord,
  'id' | 'created_at' | 'locations' | 'employees'
>;

function readLocalExpenseBills(): ExpenseBillRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalExpenseBills(rows: ExpenseBillRecord[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // ignore storage errors
  }
}

export function useExpenseBills() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel(`expense-bills-changes-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_bills' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['expense_bills'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ['expense_bills'],
    queryFn: async (): Promise<ExpenseBillRecord[]> => {
      const { data, error } = await db
        .from('expense_bills')
        .select('*, locations(name), employees(full_name)')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(5000);

      if (error) {
        if (isMissingTableError(error)) {
          return readLocalExpenseBills();
        }
        throw error;
      }

      return (data || []).map((row: any) => ({
        ...row,
        amount: Number(row.amount) || 0,
        ice_quantity: Number(row.ice_quantity) || 0,
        location_name: row.locations?.name || row.location_name || null,
        field_officer_name: row.employees?.full_name || row.field_officer_name || null,
      }));
    },
  });
}

export function useCreateExpenseBill() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (entry: ExpenseBillInsert) => {
      const { location_name, field_officer_name, ...dbPayload } = entry;
      const { data, error } = await db
        .from('expense_bills')
        .insert(dbPayload)
        .select('*, locations(name), employees(full_name)')
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          const localItem: ExpenseBillRecord = {
            ...entry,
            id: crypto.randomUUID ? crypto.randomUUID() : `eb_${Date.now()}`,
            created_at: new Date().toISOString(),
            locations: location_name ? { name: location_name } : null,
            employees: field_officer_name ? { full_name: field_officer_name } : null,
          };
          const current = readLocalExpenseBills();
          writeLocalExpenseBills([localItem, ...current]);
          return localItem;
        }
        throw error;
      }

      return data as ExpenseBillRecord;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expense_bills'] });
      queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
    },
  });
}

export function useDeleteExpenseBill() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('expense_bills').delete().eq('id', id);
      if (error) {
        if (isMissingTableError(error)) {
          const current = readLocalExpenseBills();
          writeLocalExpenseBills(current.filter((r) => r.id !== id));
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expense_bills'] });
      queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
    },
  });
}
