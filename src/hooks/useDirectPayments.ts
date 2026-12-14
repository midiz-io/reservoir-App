import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { isMissingTableError } from '@/hooks/useIceDetails';

const db = supabase as any;

const LOCAL_PAYMENTS_KEY = 'reservoir_watch_direct_payments_v1';
const LOCAL_BALANCES_KEY = 'reservoir_watch_direct_payment_balances_v1';

export type DirectPaymentSlot = 'transfer1' | 'transfer2' | 'transfer3';
export type DirectPaymentStatus = 'pending' | 'paid';

export interface DirectPaymentRecord {
  id: string;
  payment_date: string;
  location_id: string | null;
  manager_employee_id: string | null;
  manager_name: string;
  transfer_slot: DirectPaymentSlot;
  amount: number;
  reference_no: string | null;
  notes: string | null;
  status: DirectPaymentStatus;
  paid_at: string | null;
  paid_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  locations?: { name: string } | null;
  employees?: { full_name: string; email?: string | null } | null;
}

export interface DirectPaymentInsert {
  payment_date: string;
  location_id?: string | null;
  manager_employee_id?: string | null;
  manager_name: string;
  transfer_slot: DirectPaymentSlot;
  amount: number;
  reference_no?: string | null;
  notes?: string | null;
  status?: DirectPaymentStatus;
  paid_at?: string | null;
  paid_by?: string | null;
  created_by?: string | null;
}

export interface DirectPaymentBalance {
  id: string;
  scope_key: string;
  month_key: string;
  location_id: string | null;
  manager_employee_id: string | null;
  opening_balance: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

function readLocalPayments(): DirectPaymentRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_PAYMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPayments(records: DirectPaymentRecord[]) {
  try {
    localStorage.setItem(LOCAL_PAYMENTS_KEY, JSON.stringify(records));
  } catch {
    // ignore storage errors
  }
}

function readLocalBalances(): DirectPaymentBalance[] {
  try {
    const raw = localStorage.getItem(LOCAL_BALANCES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalBalances(records: DirectPaymentBalance[]) {
  try {
    localStorage.setItem(LOCAL_BALANCES_KEY, JSON.stringify(records));
  } catch {
    // ignore storage errors
  }
}

export function useDirectPayments() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel(`direct-payments-changes-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'direct_payments' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['direct_payments'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ['direct_payments'],
    queryFn: async (): Promise<DirectPaymentRecord[]> => {
      const { data, error } = await db
        .from('direct_payments')
        .select('*, locations(name), employees(full_name, email)')
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          return readLocalPayments().sort((a, b) =>
            b.payment_date.localeCompare(a.payment_date) || b.created_at.localeCompare(a.created_at)
          );
        }
        throw error;
      }

      const rows = (data || []) as DirectPaymentRecord[];
      writeLocalPayments(rows);
      return rows;
    },
  });
}

export function useCreateDirectPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: DirectPaymentInsert) => {
      const now = new Date().toISOString();
      const status: DirectPaymentStatus = input.status || 'pending';
      const payload = {
        payment_date: input.payment_date,
        location_id: input.location_id || null,
        manager_employee_id: input.manager_employee_id || null,
        manager_name: input.manager_name.trim(),
        transfer_slot: input.transfer_slot || 'transfer1',
        amount: Number(input.amount) || 0,
        reference_no: input.reference_no?.trim() || null,
        notes: input.notes?.trim() || null,
        status,
        paid_at: status === 'paid' ? (input.paid_at || now) : null,
        paid_by: status === 'paid' ? (input.paid_by || input.created_by || null) : null,
        created_by: input.created_by || null,
      };

      const { data, error } = await db
        .from('direct_payments')
        .insert(payload)
        .select('*, locations(name), employees(full_name, email)')
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          const local = readLocalPayments();
          const created: DirectPaymentRecord = {
            ...payload,
            id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            created_at: now,
            updated_at: now,
          };
          writeLocalPayments([created, ...local]);
          return created;
        }
        throw error;
      }

      return data as DirectPaymentRecord;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['direct_payments'] });
    },
  });
}

export function useMarkDirectPaymentStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      status,
      userId,
    }: {
      id: string;
      status: DirectPaymentStatus;
      userId?: string | null;
    }) => {
      const now = new Date().toISOString();
      const updates = {
        status,
        paid_at: status === 'paid' ? now : null,
        paid_by: status === 'paid' ? (userId || null) : null,
      };

      if (id.startsWith('local-')) {
        const local = readLocalPayments();
        const next = local.map((r) =>
          r.id === id ? { ...r, ...updates, updated_at: now } : r
        );
        writeLocalPayments(next);
        return next.find((r) => r.id === id);
      }

      const { data, error } = await db
        .from('direct_payments')
        .update(updates)
        .eq('id', id)
        .select('*, locations(name), employees(full_name, email)')
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          const local = readLocalPayments();
          const next = local.map((r) =>
            r.id === id ? { ...r, ...updates, updated_at: now } : r
          );
          writeLocalPayments(next);
          return next.find((r) => r.id === id);
        }
        throw error;
      }

      return data as DirectPaymentRecord;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['direct_payments'] });
    },
  });
}

export function useDeleteDirectPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      if (id.startsWith('local-')) {
        writeLocalPayments(readLocalPayments().filter((r) => r.id !== id));
        return;
      }

      const { error } = await db.from('direct_payments').delete().eq('id', id);
      if (error) {
        if (isMissingTableError(error)) {
          writeLocalPayments(readLocalPayments().filter((r) => r.id !== id));
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['direct_payments'] });
    },
  });
}

export function useDirectPaymentBalances() {
  return useQuery({
    queryKey: ['direct_payment_balances'],
    queryFn: async (): Promise<DirectPaymentBalance[]> => {
      const { data, error } = await db
        .from('direct_payment_balances')
        .select('*');

      if (error) {
        if (isMissingTableError(error)) {
          return readLocalBalances();
        }
        throw error;
      }

      const rows = (data || []) as DirectPaymentBalance[];
      writeLocalBalances(rows);
      return rows;
    },
  });
}

export function useUpsertDirectPaymentBalance() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      scope_key: string;
      month_key: string;
      location_id?: string | null;
      manager_employee_id?: string | null;
      opening_balance: number;
      updated_by?: string | null;
    }) => {
      const now = new Date().toISOString();
      const payload = {
        scope_key: input.scope_key,
        month_key: input.month_key,
        location_id: input.location_id || null,
        manager_employee_id: input.manager_employee_id || null,
        opening_balance: Number(input.opening_balance) || 0,
        updated_by: input.updated_by || null,
      };

      const { data, error } = await db
        .from('direct_payment_balances')
        .upsert(payload, { onConflict: 'scope_key' })
        .select()
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          const local = readLocalBalances();
          const idx = local.findIndex((b) => b.scope_key === payload.scope_key);
          const item: DirectPaymentBalance = {
            ...payload,
            id: idx >= 0 ? local[idx].id : `local-bal-${Date.now()}`,
            created_at: idx >= 0 ? local[idx].created_at : now,
            updated_at: now,
          };
          if (idx >= 0) {
            local[idx] = item;
          } else {
            local.push(item);
          }
          writeLocalBalances(local);
          return item;
        }
        throw error;
      }

      return data as DirectPaymentBalance;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['direct_payment_balances'] });
    },
  });
}
