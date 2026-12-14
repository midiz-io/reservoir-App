import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { isMissingTableError } from '@/hooks/useIceDetails';

const db = supabase as any;
const LOCAL_STORAGE_KEY = 'reservoir_watch_center_expenses_v1';

export interface ExpenseReceipt {
  id: string;
  type: string;
  category: string;
  amount: number;
  fileUrl?: string;
}

export interface CenterExpenseRecord {
  id: string;
  entry_date: string;
  location_id: string | null;
  location_name?: string | null;
  balance: number;
  transfer1: number;
  transfer2: number;
  transfer3: number;
  ice_quantity: number;
  ice: number;
  commission: number;
  fuel: number;
  mileage: number;
  food: number;
  other_ops: number;
  purchasing_kg: number;
  purchasing_center: number;
  other_purchasing: number;
  capital: number;
  spending: number;
  remainder: number;
  receipts: ExpenseReceipt[];
  created_by?: string | null;
  created_at?: string;
  locations?: { name: string } | null;
}

export type CenterExpenseInsert = Omit<CenterExpenseRecord, 'id' | 'created_at' | 'locations'>;

function readLocalExpenses(): CenterExpenseRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalExpenses(rows: CenterExpenseRecord[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // ignore storage errors
  }
}

export function useCenterExpenses() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel(`center-expenses-changes-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'center_expenses' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ['center_expenses'],
    queryFn: async (): Promise<CenterExpenseRecord[]> => {
      const { data, error } = await db
        .from('center_expenses')
        .select('*, locations(name)')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          return readLocalExpenses();
        }
        throw error;
      }

      return (data || []).map((row: any) => ({
        ...row,
        commission: Number(row.commission) || 0,
        receipts: Array.isArray(row.receipts) ? row.receipts : [],
        location_name: row.locations?.name || row.location_name || null,
      }));
    },
  });
}

function isMissingCommissionColumnError(error: any): boolean {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  const code = String(error.code || '');
  return code === '42703' || code === 'PGRST204' || msg.includes('commission');
}

export function useCreateCenterExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (entry: CenterExpenseInsert) => {
      const { location_name, ...dbPayload } = entry;
      let { data, error } = await db
        .from('center_expenses')
        .insert(dbPayload)
        .select('*, locations(name)')
        .single();

      // Fallback cleanly if commission column hasn't been added in Supabase yet
      if (error && !isMissingTableError(error) && isMissingCommissionColumnError(error)) {
        const { commission: _omit, ...withoutCommission } = dbPayload;
        const retry = await db
          .from('center_expenses')
          .insert(withoutCommission)
          .select('*, locations(name)')
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        if (isMissingTableError(error)) {
          const localItem: CenterExpenseRecord = {
            ...entry,
            id: crypto.randomUUID ? crypto.randomUUID() : `ce_${Date.now()}`,
            created_at: new Date().toISOString(),
            locations: location_name ? { name: location_name } : null,
          };
          const current = readLocalExpenses();
          writeLocalExpenses([localItem, ...current]);
          return localItem;
        }
        throw error;
      }

      return data as CenterExpenseRecord;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
    },
  });
}

export function useUpdateCenterExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, location_name, ...updates }: Partial<CenterExpenseInsert> & { id: string }) => {
      let { data, error } = await db
        .from('center_expenses')
        .update(updates)
        .eq('id', id)
        .select('*, locations(name)')
        .single();

      if (error && !isMissingTableError(error) && isMissingCommissionColumnError(error)) {
        const { commission: _omit, ...withoutCommission } = updates;
        const retry = await db
          .from('center_expenses')
          .update(withoutCommission)
          .eq('id', id)
          .select('*, locations(name)')
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        if (isMissingTableError(error)) {
          const current = readLocalExpenses();
          const next = current.map((r) =>
            r.id === id
              ? {
                  ...r,
                  ...updates,
                  location_name: location_name ?? r.location_name,
                  locations: location_name ? { name: location_name } : r.locations,
                }
              : r
          );
          writeLocalExpenses(next);
          return next.find((r) => r.id === id) as CenterExpenseRecord;
        }
        throw error;
      }

      return data as CenterExpenseRecord;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
    },
  });
}

export function useDeleteCenterExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('center_expenses').delete().eq('id', id);
      if (error) {
        if (isMissingTableError(error)) {
          const current = readLocalExpenses();
          writeLocalExpenses(current.filter((r) => r.id !== id));
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['center_expenses'] });
    },
  });
}
