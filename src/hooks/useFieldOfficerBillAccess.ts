import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/context/AuthContext';
import { useCurrentEmployee } from '@/hooks/useEmployees';
import { isMissingTableError } from '@/hooks/useIceDetails';

const db = supabase as any;

const SETTING_KEY = 'field_officer_bill_entry_access';
const LOCAL_STORAGE_KEY = 'reservoir_watch_fo_bill_entry_access_v1';

export interface FieldOfficerBillAccessConfig {
  /** Master switch: turn OFF to revoke Bill Entry from all field officers after training */
  enabled: boolean;
  /** When true, every active field officer (employee role) gets Bill Entry access */
  allowAllOfficers: boolean;
  /** Name/email keywords granted access when allowAllOfficers is false (default: Nimantha, Amal, Neelaka, Isuru) */
  allowedOfficerNames: string[];
  /** Explicit employee IDs granted access */
  allowedEmployeeIds: string[];
}

export const DEFAULT_FIELD_OFFICER_BILL_ACCESS: FieldOfficerBillAccessConfig = {
  enabled: true,
  allowAllOfficers: false,
  allowedOfficerNames: ['nimantha', 'amal', 'neelaka', 'isuru'],
  allowedEmployeeIds: [],
};

function readLocalConfig(): FieldOfficerBillAccessConfig {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return DEFAULT_FIELD_OFFICER_BILL_ACCESS;
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      allowAllOfficers: Boolean(parsed.allowAllOfficers),
      allowedOfficerNames: Array.isArray(parsed.allowedOfficerNames)
        ? parsed.allowedOfficerNames
        : DEFAULT_FIELD_OFFICER_BILL_ACCESS.allowedOfficerNames,
      allowedEmployeeIds: Array.isArray(parsed.allowedEmployeeIds)
        ? parsed.allowedEmployeeIds
        : [],
    };
  } catch {
    return DEFAULT_FIELD_OFFICER_BILL_ACCESS;
  }
}

function writeLocalConfig(config: FieldOfficerBillAccessConfig) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function isOfficerGrantedBillEntry(
  config: FieldOfficerBillAccessConfig,
  employee: { id?: string | null; full_name?: string | null; email?: string | null } | null | undefined,
  userEmail?: string | null
): boolean {
  if (!config.enabled) return false;
  if (config.allowAllOfficers) return true;

  if (employee?.id && config.allowedEmployeeIds.includes(employee.id)) {
    return true;
  }

  const haystacks = [
    employee?.full_name || '',
    employee?.email || '',
    userEmail || '',
  ]
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean);

  return config.allowedOfficerNames.some((kw) => {
    const clean = kw.toLowerCase().trim();
    if (!clean) return false;
    return haystacks.some((h) => h.includes(clean));
  });
}

export function useFieldOfficerBillAccessConfig() {
  return useQuery({
    queryKey: ['app_feature_settings', SETTING_KEY],
    queryFn: async (): Promise<FieldOfficerBillAccessConfig> => {
      try {
        const { data, error } = await db
          .from('app_feature_settings')
          .select('setting_value')
          .eq('setting_key', SETTING_KEY)
          .maybeSingle();

        if (!error && data?.setting_value) {
          const val = data.setting_value;
          const merged: FieldOfficerBillAccessConfig = {
            enabled: typeof val.enabled === 'boolean' ? val.enabled : true,
            allowAllOfficers: Boolean(val.allowAllOfficers),
            allowedOfficerNames: Array.isArray(val.allowedOfficerNames)
              ? val.allowedOfficerNames
              : DEFAULT_FIELD_OFFICER_BILL_ACCESS.allowedOfficerNames,
            allowedEmployeeIds: Array.isArray(val.allowedEmployeeIds)
              ? val.allowedEmployeeIds
              : [],
          };
          writeLocalConfig(merged);
          return merged;
        }
      } catch {
        // Fallback to local config if table doesn't exist yet
      }
      return readLocalConfig();
    },
    staleTime: 30_000,
  });
}

export function useUpdateFieldOfficerBillAccessConfig() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (nextConfig: FieldOfficerBillAccessConfig) => {
      writeLocalConfig(nextConfig);
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await db
        .from('app_feature_settings')
        .upsert(
          {
            setting_key: SETTING_KEY,
            setting_value: nextConfig,
            updated_by: user?.id || null,
          },
          { onConflict: 'setting_key' }
        );
      if (error && !isMissingTableError(error)) {
        throw error;
      }
      return nextConfig;
    },
    onSuccess: (nextConfig) => {
      queryClient.setQueryData(['app_feature_settings', SETTING_KEY], nextConfig);
      queryClient.invalidateQueries({ queryKey: ['app_feature_settings', SETTING_KEY] });
    },
  });
}

/**
 * Convenience hook returning whether the currently logged-in user
 * is allowed to access and submit bills in Bill Entry.
 */
export function useCanAccessBillEntry() {
  const { user, userRole } = useAuth();
  const isEmployee = userRole === 'employee';
  const { data: currentEmployee, isLoading: empLoading } = useCurrentEmployee(user?.id, isEmployee);
  const { data: config, isLoading: cfgLoading } = useFieldOfficerBillAccessConfig();

  if (userRole === 'super_admin' || userRole === 'fisheries_association') {
    return { canAccessBillEntry: true, isLoading: false, currentEmployee: null };
  }

  if (isEmployee) {
    const effectiveConfig = config || DEFAULT_FIELD_OFFICER_BILL_ACCESS;
    const allowed = isOfficerGrantedBillEntry(effectiveConfig, currentEmployee, user?.email);
    return {
      canAccessBillEntry: allowed,
      isLoading: empLoading || cfgLoading,
      currentEmployee,
    };
  }

  return { canAccessBillEntry: false, isLoading: false, currentEmployee: null };
}
