import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Bell,
  MapPin,
  Shield,
  Database,
  Save,
  Receipt,
  Loader2,
  Users,
  Lock,
  ThermometerSnowflake,
  Hash,
  Layers,
} from 'lucide-react';
import { toast } from 'sonner';
import { useEmployees } from '@/hooks/useEmployees';
import {
  DEFAULT_FIELD_OFFICER_BILL_ACCESS,
  FieldOfficerBillAccessConfig,
  isOfficerGrantedBillEntry,
  useFieldOfficerBillAccessConfig,
  useUpdateFieldOfficerBillAccessConfig,
} from '@/hooks/useFieldOfficerBillAccess';
import {
  DEFAULT_MODULE_ACCESS_RESTRICTIONS,
  isOfficerAllowedIceDetails,
  ModuleAccessRestrictionsConfig,
  useModuleAccessRestrictionsConfig,
  useUpdateModuleAccessRestrictionsConfig,
} from '@/hooks/useModuleAccessRestrictions';

export default function SettingsPage() {
  const { data: billAccessConfig } = useFieldOfficerBillAccessConfig();
  const updateBillAccess = useUpdateFieldOfficerBillAccessConfig();
  const { data: moduleRestrictions } = useModuleAccessRestrictionsConfig();
  const updateModuleRestrictions = useUpdateModuleAccessRestrictionsConfig();
  const { data: employees } = useEmployees();

  const [accessForm, setAccessForm] = useState<FieldOfficerBillAccessConfig>(
    DEFAULT_FIELD_OFFICER_BILL_ACCESS
  );
  const [officerKeywordsText, setOfficerKeywordsText] = useState(
    DEFAULT_FIELD_OFFICER_BILL_ACCESS.allowedOfficerNames.join(', ')
  );

  const [restrictionForm, setRestrictionForm] = useState<ModuleAccessRestrictionsConfig>(
    DEFAULT_MODULE_ACCESS_RESTRICTIONS
  );
  const [iceKeywordsText, setIceKeywordsText] = useState(
    DEFAULT_MODULE_ACCESS_RESTRICTIONS.iceDetailsAllowedOfficers.join(', ')
  );

  useEffect(() => {
    if (billAccessConfig) {
      setAccessForm(billAccessConfig);
      setOfficerKeywordsText((billAccessConfig.allowedOfficerNames || []).join(', '));
    }
  }, [billAccessConfig]);

  useEffect(() => {
    if (moduleRestrictions) {
      setRestrictionForm(moduleRestrictions);
      setIceKeywordsText((moduleRestrictions.iceDetailsAllowedOfficers || []).join(', '));
    }
  }, [moduleRestrictions]);

  const fieldOfficers = useMemo(() => {
    return (employees || [])
      .filter((e) => e.role === 'employee' && e.status !== 'inactive')
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [employees]);

  const toggleEmployeeIdAccess = (empId: string, fullName: string, currentlyHasAccess: boolean) => {
    if (currentlyHasAccess) {
      // Remove from both allowedEmployeeIds and matching keywords
      const lowerName = fullName.toLowerCase();
      const nextNames = accessForm.allowedOfficerNames.filter(
        (kw) => !lowerName.includes(kw.toLowerCase().trim())
      );
      const nextIds = accessForm.allowedEmployeeIds.filter((id) => id !== empId);
      setAccessForm((prev) => ({
        ...prev,
        allowedOfficerNames: nextNames,
        allowedEmployeeIds: nextIds,
      }));
      setOfficerKeywordsText(nextNames.join(', '));
    } else {
      const nextIds = Array.from(new Set([...accessForm.allowedEmployeeIds, empId]));
      setAccessForm((prev) => ({
        ...prev,
        allowedEmployeeIds: nextIds,
      }));
    }
  };

  const toggleIceOfficerAccess = (empId: string, fullName: string, currentlyAllowed: boolean) => {
    if (currentlyAllowed) {
      const lowerName = fullName.toLowerCase();
      const nextNames = restrictionForm.iceDetailsAllowedOfficers.filter(
        (kw) => !lowerName.includes(kw.toLowerCase().trim())
      );
      const nextIds = restrictionForm.iceDetailsAllowedEmployeeIds.filter((id) => id !== empId);
      setRestrictionForm((prev) => ({
        ...prev,
        iceDetailsAllowedOfficers: nextNames,
        iceDetailsAllowedEmployeeIds: nextIds,
      }));
      setIceKeywordsText(nextNames.join(', '));
    } else {
      const nextIds = Array.from(new Set([...restrictionForm.iceDetailsAllowedEmployeeIds, empId]));
      setRestrictionForm((prev) => ({
        ...prev,
        iceDetailsAllowedEmployeeIds: nextIds,
      }));
    }
  };

  const handleSaveRestrictions = async () => {
    const parsedIceNames = iceKeywordsText
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const payload: ModuleAccessRestrictionsConfig = {
      ...restrictionForm,
      iceDetailsAllowedOfficers: parsedIceNames,
    };

    try {
      await updateModuleRestrictions.mutateAsync(payload);
      toast.success('Center & Module access restrictions saved!');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save access restrictions');
    }
  };

  const handleSaveBillAccess = async () => {
    const parsedNames = officerKeywordsText
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const payload: FieldOfficerBillAccessConfig = {
      ...accessForm,
      allowedOfficerNames: parsedNames,
    };

    try {
      await updateBillAccess.mutateAsync(payload);
      toast.success(
        payload.enabled
          ? 'Field Officer Bill Entry access updated!'
          : 'Field Officer Bill Entry access disabled for all field officers.'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save access settings');
    }
  };

  return (
    <div className="animate-fade-in max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-display font-bold text-foreground">Settings</h1>
        <p className="text-muted-foreground">Configure application preferences and access controls</p>
      </div>

      <div className="space-y-6">
        {/* Field Officer Temporary Bill Entry Access */}
        <Card className="border-primary/30 shadow-sm">
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Receipt className="h-5 w-5 text-primary" />
                Field Officer Bill Entry Access (Training Mode)
              </CardTitle>
              <Badge
                variant={accessForm.enabled ? 'default' : 'secondary'}
                className={accessForm.enabled ? 'bg-emerald-600' : ''}
              >
                {accessForm.enabled ? 'Active' : 'Disabled'}
              </Badge>
            </div>
            <CardDescription>
              Temporarily grant Field Officers access to Bill Entry during training. Turn off anytime once associations take over bill entry.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="font-semibold">Enable Field Officer Bill Entry Access</Label>
                <p className="text-sm text-muted-foreground">
                  Turn this OFF after training to immediately revoke Bill Entry from all field officer logins.
                </p>
              </div>
              <Switch
                checked={accessForm.enabled}
                onCheckedChange={(checked) => setAccessForm((prev) => ({ ...prev, enabled: checked }))}
              />
            </div>

            {accessForm.enabled && (
              <>
                <Separator />
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Allow All Field Officers</Label>
                    <p className="text-sm text-muted-foreground">
                      When off, only selected officers (default: Nimantha, Amal, Neelaka, Isuru) can access Bill Entry.
                    </p>
                  </div>
                  <Switch
                    checked={accessForm.allowAllOfficers}
                    onCheckedChange={(checked) =>
                      setAccessForm((prev) => ({ ...prev, allowAllOfficers: checked }))
                    }
                  />
                </div>

                {!accessForm.allowAllOfficers && (
                  <>
                    <Separator />
                    <div className="space-y-2">
                      <Label htmlFor="fo-keywords" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Allowed Officer Name Keywords (comma separated)
                      </Label>
                      <Input
                        id="fo-keywords"
                        value={officerKeywordsText}
                        onChange={(e) => {
                          setOfficerKeywordsText(e.target.value);
                          setAccessForm((prev) => ({
                            ...prev,
                            allowedOfficerNames: e.target.value
                              .split(/[,;\n]+/)
                              .map((s) => s.trim().toLowerCase())
                              .filter(Boolean),
                          }));
                        }}
                        placeholder="nimantha, amal, neelaka, isuru"
                      />
                    </div>

                    {fieldOfficers.length > 0 && (
                      <div className="space-y-2 pt-2">
                        <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5" />
                          Active Field Officers Access Preview
                        </Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-2 rounded-lg border bg-muted/20">
                          {fieldOfficers.map((emp) => {
                            const hasAccess = isOfficerGrantedBillEntry(accessForm, emp, emp.email);
                            return (
                              <label
                                key={emp.id}
                                className="flex items-center gap-2.5 p-2 rounded-md bg-background border cursor-pointer hover:border-primary/40"
                              >
                                <Checkbox
                                  checked={hasAccess}
                                  onCheckedChange={() =>
                                    toggleEmployeeIdAccess(emp.id, emp.full_name, hasAccess)
                                  }
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium truncate">{emp.full_name}</p>
                                  <p className="text-[11px] text-muted-foreground truncate">{emp.email}</p>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            <div className="pt-2">
              <Button
                type="button"
                onClick={handleSaveBillAccess}
                disabled={updateBillAccess.isPending}
                className="gradient-water"
              >
                {updateBillAccess.isPending ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-2" />
                )}
                Save Bill Entry Access
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Center & Module Access Restrictions (Enable / Disable per module) */}
        <Card className="border-amber-500/30 shadow-sm">
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Lock className="h-5 w-5 text-amber-600" />
                Center &amp; Module Access Restrictions
              </CardTitle>
              <Badge variant="outline" className="border-amber-500/40 text-amber-700 bg-amber-500/10">
                Field Officer Scope Controls
              </Badge>
            </div>
            <CardDescription>
              Enable or disable center-level data isolation for Field Officer logins. Admins always see all centers and sheets.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* 1. Center Expenses Restriction */}
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label className="font-semibold flex items-center gap-1.5">
                  <Receipt className="h-4 w-4 text-primary" />
                  Restrict Center Expenses to Assigned Center Only
                </Label>
                <p className="text-sm text-muted-foreground">
                  When ON, each officer (e.g. Amal) sees only their own assigned center&apos;s expense sheets &amp; receipts.
                </p>
              </div>
              <Switch
                checked={restrictionForm.restrictCenterExpensesToOwnCenter}
                onCheckedChange={(checked) =>
                  setRestrictionForm((prev) => ({ ...prev, restrictCenterExpensesToOwnCenter: checked }))
                }
              />
            </div>

            <Separator />

            {/* 2. Tag Tracking Restriction */}
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label className="font-semibold flex items-center gap-1.5">
                  <Hash className="h-4 w-4 text-primary" />
                  Restrict Tag Tracking to Assigned Center / Officer Only
                </Label>
                <p className="text-sm text-muted-foreground">
                  When ON, officers only see sent tag ranges &amp; individual tags for their own center, reservoirs, or themselves.
                </p>
              </div>
              <Switch
                checked={restrictionForm.restrictTagTrackingToOwnCenter}
                onCheckedChange={(checked) =>
                  setRestrictionForm((prev) => ({ ...prev, restrictTagTrackingToOwnCenter: checked }))
                }
              />
            </div>

            <Separator />

            {/* 3. Reservoir Breakdown Restriction */}
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label className="font-semibold flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-primary" />
                  Restrict Reservoir Breakdown to Assigned Center Only
                </Label>
                <p className="text-sm text-muted-foreground">
                  When ON, officers only see PL Stocked, Harvested &amp; Outstanding Scampi for reservoirs in their assigned center.
                </p>
              </div>
              <Switch
                checked={restrictionForm.restrictReservoirBreakdownToOwnCenter}
                onCheckedChange={(checked) =>
                  setRestrictionForm((prev) => ({ ...prev, restrictReservoirBreakdownToOwnCenter: checked }))
                }
              />
            </div>

            <Separator />

            {/* 4. Ice Details Restriction */}
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label className="font-semibold flex items-center gap-1.5">
                  <ThermometerSnowflake className="h-4 w-4 text-sky-600" />
                  Restrict Ice Details Access (Nimantha &amp; Tharaka Only)
                </Label>
                <p className="text-sm text-muted-foreground">
                  When ON, Ice Details is hidden from other officers (e.g. Amal), and Nimantha / Tharaka each see only their own sheet.
                </p>
              </div>
              <Switch
                checked={restrictionForm.restrictIceDetailsAccess}
                onCheckedChange={(checked) =>
                  setRestrictionForm((prev) => ({ ...prev, restrictIceDetailsAccess: checked }))
                }
              />
            </div>

            {restrictionForm.restrictIceDetailsAccess && (
              <div className="rounded-xl border bg-muted/20 p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ice-keywords" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Officers Allowed to View Ice Details (comma separated)
                  </Label>
                  <Input
                    id="ice-keywords"
                    value={iceKeywordsText}
                    onChange={(e) => {
                      setIceKeywordsText(e.target.value);
                      setRestrictionForm((prev) => ({
                        ...prev,
                        iceDetailsAllowedOfficers: e.target.value
                          .split(/[,;\n]+/)
                          .map((s) => s.trim().toLowerCase())
                          .filter(Boolean),
                      }));
                    }}
                    placeholder="nimantha, tharaka"
                  />
                </div>

                {fieldOfficers.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                    {fieldOfficers.map((emp) => {
                      const allowed = isOfficerAllowedIceDetails(restrictionForm, emp, emp.email);
                      return (
                        <label
                          key={emp.id}
                          className="flex items-center gap-2.5 p-2 rounded-md bg-background border cursor-pointer hover:border-primary/40"
                        >
                          <Checkbox
                            checked={allowed}
                            onCheckedChange={() => toggleIceOfficerAccess(emp.id, emp.full_name, allowed)}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">{emp.full_name}</p>
                            <p className="text-[11px] text-muted-foreground truncate">{emp.email}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="pt-2">
              <Button
                type="button"
                onClick={handleSaveRestrictions}
                disabled={updateModuleRestrictions.isPending}
                className="gradient-water"
              >
                {updateModuleRestrictions.isPending ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-2" />
                )}
                Save Access Restrictions
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Geofencing Settings */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MapPin className="h-5 w-5 text-primary" />
              Geofencing
            </CardTitle>
            <CardDescription>Configure location tracking and geofence settings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>High Accuracy Mode</Label>
                <p className="text-sm text-muted-foreground">
                  Use GPS for more accurate location (uses more battery)
                </p>
              </div>
              <Switch defaultChecked />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Background Tracking</Label>
                <p className="text-sm text-muted-foreground">
                  Continue tracking when app is in background
                </p>
              </div>
              <Switch defaultChecked />
            </div>
            <Separator />
            <div className="space-y-2">
              <Label htmlFor="update-interval">Update Interval (seconds)</Label>
              <Input
                id="update-interval"
                type="number"
                defaultValue={10}
                min={5}
                max={60}
                className="max-w-32"
              />
            </div>
          </CardContent>
        </Card>

        {/* Notifications */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Bell className="h-5 w-5 text-primary" />
              Notifications
            </CardTitle>
            <CardDescription>Manage notification preferences</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Geofence Entry Alerts</Label>
                <p className="text-sm text-muted-foreground">
                  Notify when entering a reservoir zone
                </p>
              </div>
              <Switch defaultChecked />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Data Entry Reminders</Label>
                <p className="text-sm text-muted-foreground">
                  Remind to submit data when in zone for extended time
                </p>
              </div>
              <Switch defaultChecked />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>System Alerts</Label>
                <p className="text-sm text-muted-foreground">
                  Receive alerts about system status and updates
                </p>
              </div>
              <Switch defaultChecked />
            </div>
          </CardContent>
        </Card>

        {/* Security */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Shield className="h-5 w-5 text-primary" />
              Security
            </CardTitle>
            <CardDescription>Security and authentication settings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Two-Factor Authentication</Label>
                <p className="text-sm text-muted-foreground">
                  Require 2FA for login
                </p>
              </div>
              <Switch />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Auto Logout</Label>
                <p className="text-sm text-muted-foreground">
                  Automatically log out after 30 minutes of inactivity
                </p>
              </div>
              <Switch defaultChecked />
            </div>
          </CardContent>
        </Card>

        {/* Data */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Database className="h-5 w-5 text-primary" />
              Data Management
            </CardTitle>
            <CardDescription>Manage offline data and sync settings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Offline Mode</Label>
                <p className="text-sm text-muted-foreground">
                  Cache data for offline access
                </p>
              </div>
              <Switch defaultChecked />
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Auto Sync</Label>
                <p className="text-sm text-muted-foreground">
                  Automatically sync data when connection is available
                </p>
              </div>
              <Switch defaultChecked />
            </div>
          </CardContent>
        </Card>

        {/* Save Button */}
        <Button
          onClick={async () => {
            await handleSaveBillAccess();
            await handleSaveRestrictions();
          }}
          className="gradient-water"
        >
          <Save className="h-4 w-4 mr-2" />
          Save All Settings
        </Button>
      </div>
    </div>
  );
}
