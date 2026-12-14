import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/context/AuthContext';
import { useCurrentEmployee } from '@/hooks/useEmployees';
import { isMissingTableError, IceSheetName } from '@/hooks/useIceDetails';

const db = supabase as any;

const SETTING_KEY = 'module_access_restrictions';
const LOCAL_STORAGE_KEY = 'reservoir_watch_module_access_restrictions_v1';

export interface ModuleAccessRestrictionsConfig {
  /** Field Officers only see Center Expenses for their assigned center(s) */
  restrictCenterExpensesToOwnCenter: boolean;
  /** Field Officers only see Tag Tracking batches/tags for their assigned center/reservoirs/self */
  restrictTagTrackingToOwnCenter: boolean;
  /** Hide Ice Details from unassigned officers (e.g. Amal) and restrict Nimantha/Tharaka to their own sheet */
  restrictIceDetailsAccess: boolean;
  /** Officer name/email keywords allowed to access Ice Details when restrictIceDetailsAccess is ON */
  iceDetailsAllowedOfficers: string[];
  /** Explicit employee IDs allowed to access Ice Details when restrictIceDetailsAccess is ON */
  iceDetailsAllowedEmployeeIds: string[];
  /** Field Officers only see Reservoir Breakdown for reservoirs in their assigned center(s) */
  restrictReservoirBreakdownToOwnCenter: boolean;
}

export const DEFAULT_MODULE_ACCESS_RESTRICTIONS: ModuleAccessRestrictionsConfig = {
  restrictCenterExpensesToOwnCenter: true,
  restrictTagTrackingToOwnCenter: true,
  restrictIceDetailsAccess: true,
  iceDetailsAllowedOfficers: ['nimantha', 'tharaka'],
  iceDetailsAllowedEmployeeIds: [],
  restrictReservoirBreakdownToOwnCenter: true,
};

function sanitizeConfig(raw: any): ModuleAccessRestrictionsConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_MODULE_ACCESS_RESTRICTIONS;
  return {
    restrictCenterExpensesToOwnCenter:
      typeof raw.restrictCenterExpensesToOwnCenter === 'boolean'
        ? raw.restrictCenterExpensesToOwnCenter
        : true,
    restrictTagTrackingToOwnCenter:
      typeof raw.restrictTagTrackingToOwnCenter === 'boolean'
        ? raw.restrictTagTrackingToOwnCenter
        : true,
    restrictIceDetailsAccess:
      typeof raw.restrictIceDetailsAccess === 'boolean'
        ? raw.restrictIceDetailsAccess
        : true,
    iceDetailsAllowedOfficers: Array.isArray(raw.iceDetailsAllowedOfficers)
      ? raw.iceDetailsAllowedOfficers
      : DEFAULT_MODULE_ACCESS_RESTRICTIONS.iceDetailsAllowedOfficers,
    iceDetailsAllowedEmployeeIds: Array.isArray(raw.iceDetailsAllowedEmployeeIds)
      ? raw.iceDetailsAllowedEmployeeIds
      : [],
    restrictReservoirBreakdownToOwnCenter:
      typeof raw.restrictReservoirBreakdownToOwnCenter === 'boolean'
        ? raw.restrictReservoirBreakdownToOwnCenter
        : true,
  };
}

function readLocalConfig(): ModuleAccessRestrictionsConfig {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return DEFAULT_MODULE_ACCESS_RESTRICTIONS;
    return sanitizeConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_MODULE_ACCESS_RESTRICTIONS;
  }
}

function writeLocalConfig(config: ModuleAccessRestrictionsConfig) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function isOfficerAllowedIceDetails(
  config: ModuleAccessRestrictionsConfig,
  employee: { id?: string | null; full_name?: string | null; email?: string | null } | null | undefined,
  userEmail?: string | null
): boolean {
  if (!config.restrictIceDetailsAccess) return true;

  if (employee?.id && config.iceDetailsAllowedEmployeeIds.includes(employee.id)) {
    return true;
  }

  const haystacks = [employee?.full_name || '', employee?.email || '', userEmail || '']
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean);

  return config.iceDetailsAllowedOfficers.some((kw) => {
    const clean = kw.toLowerCase().trim();
    if (!clean) return false;
    return haystacks.some((h) => h.includes(clean));
  });
}

export function getOfficerAllowedIceSheets(
  config: ModuleAccessRestrictionsConfig,
  employee: { id?: string | null; full_name?: string | null; email?: string | null } | null | undefined,
  userEmail?: string | null
): IceSheetName[] {
  if (!config.restrictIceDetailsAccess) {
    return ['Nimantha', 'Tharaka'];
  }
  if (!isOfficerAllowedIceDetails(config, employee, userEmail)) {
    return [];
  }

  const combined = `${employee?.full_name || ''} ${employee?.email || ''} ${userEmail || ''}`.toLowerCase();
  const isNimantha = combined.includes('nimantha');
  const isTharaka = combined.includes('tharaka');

  if (isNimantha && !isTharaka) return ['Nimantha'];
  if (isTharaka && !isNimantha) return ['Tharaka'];
  return ['Nimantha', 'Tharaka'];
}

export function useModuleAccessRestrictionsConfig() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel(`module-restrictions-changes-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_feature_settings' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['app_feature_settings', SETTING_KEY] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({
    queryKey: ['app_feature_settings', SETTING_KEY],
    queryFn: async (): Promise<ModuleAccessRestrictionsConfig> => {
      try {
        const { data, error } = await db
          .from('app_feature_settings')
          .select('setting_value')
          .eq('setting_key', SETTING_KEY)
          .maybeSingle();

        if (!error && data?.setting_value) {
          const merged = sanitizeConfig(data.setting_value);
          writeLocalConfig(merged);
          return merged;
        }
      } catch {
        // Fallback to local config if table not created yet
      }
      return readLocalConfig();
    },
    staleTime: 30_000,
  });
}

export function useUpdateModuleAccessRestrictionsConfig() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (nextConfig: ModuleAccessRestrictionsConfig) => {
      const clean = sanitizeConfig(nextConfig);
      writeLocalConfig(clean);
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await db
        .from('app_feature_settings')
        .upsert(
          {
            setting_key: SETTING_KEY,
            setting_value: clean,
            updated_by: user?.id || null,
          },
          { onConflict: 'setting_key' }
        );
      if (error && !isMissingTableError(error)) {
        throw error;
      }
      return clean;
    },
    onSuccess: (clean) => {
      queryClient.setQueryData(['app_feature_settings', SETTING_KEY], clean);
      queryClient.invalidateQueries({ queryKey: ['app_feature_settings', SETTING_KEY] });
    },
  });
}

/**
 * Unified hook returning the current user's effective center/module visibility scope.
 * Super admins are never restricted; field officers (employee role) obey each restriction toggle.
 */
export function useEffectiveEmployeeScope() {
  const { user, userRole } = useAuth();
  const isSuperAdmin = userRole === 'super_admin';
  const isEmployee = userRole === 'employee';

  const { data: currentEmployee, isLoading: empLoading } = useCurrentEmployee(user?.id, isEmployee);
  const { data: config, isLoading: cfgLoading } = useModuleAccessRestrictionsConfig();

  const restrictions = config || DEFAULT_MODULE_ACCESS_RESTRICTIONS;

  const assignedLocationIds = useMemo<string[]>(() => {
    if (!currentEmployee?.assigned_locations || !Array.isArray(currentEmployee.assigned_locations)) {
      return [];
    }
    return currentEmployee.assigned_locations.filter(Boolean);
  }, [currentEmployee]);

  const assignedReservoirIds = useMemo<string[]>(() => {
    if (!currentEmployee?.assigned_reservoirs || !Array.isArray(currentEmployee.assigned_reservoirs)) {
      return [];
    }
    return currentEmployee.assigned_reservoirs.filter(Boolean);
  }, [currentEmployee]);

  const canAccessIceDetails = useMemo(() => {
    if (isSuperAdmin) return true;
    if (!isEmployee) return false;
    return isOfficerAllowedIceDetails(restrictions, currentEmployee, user?.email);
  }, [isSuperAdmin, isEmployee, restrictions, currentEmployee, user?.email]);

  const allowedIceSheets = useMemo<IceSheetName[]>(() => {
    if (isSuperAdmin) return ['Nimantha', 'Tharaka'];
    if (!isEmployee) return [];
    return getOfficerAllowedIceSheets(restrictions, currentEmployee, user?.email);
  }, [isSuperAdmin, isEmployee, restrictions, currentEmployee, user?.email]);

  return {
    isSuperAdmin,
    isEmployee,
    currentEmployee: isEmployee ? currentEmployee : null,
    assignedLocationIds,
    assignedReservoirIds,
    restrictions,
    isCenterExpensesRestricted: isEmployee && restrictions.restrictCenterExpensesToOwnCenter,
    isTagTrackingRestricted: isEmployee && restrictions.restrictTagTrackingToOwnCenter,
    isIceDetailsRestricted: isEmployee && restrictions.restrictIceDetailsAccess,
    isReservoirBreakdownRestricted: isEmployee && restrictions.restrictReservoirBreakdownToOwnCenter,
    canAccessIceDetails,
    allowedIceSheets,
    isLoading: isEmployee && (empLoading || cfgLoading),
  };
}
