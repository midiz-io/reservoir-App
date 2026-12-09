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

export default function SettingsPage() {
  const { data: billAccessConfig } = useFieldOfficerBillAccessConfig();
  const updateBillAccess = useUpdateFieldOfficerBillAccessConfig();
  const { data: employees } = useEmployees();

  const [accessForm, setAccessForm] = useState<FieldOfficerBillAccessConfig>(
    DEFAULT_FIELD_OFFICER_BILL_ACCESS
  );
  const [officerKeywordsText, setOfficerKeywordsText] = useState(
    DEFAULT_FIELD_OFFICER_BILL_ACCESS.allowedOfficerNames.join(', ')
  );

  useEffect(() => {
    if (billAccessConfig) {
      setAccessForm(billAccessConfig);
      setOfficerKeywordsText((billAccessConfig.allowedOfficerNames || []).join(', '));
    }
  }, [billAccessConfig]);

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
        <Button onClick={handleSaveBillAccess} className="gradient-water">
          <Save className="h-4 w-4 mr-2" />
          Save Settings
        </Button>
      </div>
    </div>
  );
}
