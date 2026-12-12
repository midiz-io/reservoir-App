import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Save,
  Wifi,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  normalizeGoogleSheetOpenUrl,
  testAppsScriptConnection,
} from '@/lib/googleSheetSync';
import {
  useGoogleSheetSyncConfig,
  useSaveGoogleSheetSyncConfig,
  useSyncCollectionBillsToSheet,
} from '@/hooks/useGoogleSheetSync';

interface GoogleSheetSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bills: any[];
  sheetTitle?: string;
}

export function GoogleSheetSyncDialog({
  open,
  onOpenChange,
  bills,
  sheetTitle = 'Collection Bills',
}: GoogleSheetSyncDialogProps) {
  const { data: config } = useGoogleSheetSyncConfig();
  const saveConfig = useSaveGoogleSheetSyncConfig();
  const syncMutation = useSyncCollectionBillsToSheet();

  const [sheetUrl, setSheetUrl] = useState('');
  const [appsScriptUrl, setAppsScriptUrl] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [copiedScript, setCopiedScript] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (config) {
      setSheetUrl(config.sheet_url || '');
      setAppsScriptUrl(config.apps_script_url || '');
      setAutoSync(config.auto_sync_enabled ?? true);
    }
    setTestResult(null);
  }, [config, open]);

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      toast.success('Updated Apps Script copied! Paste it into Extensions → Apps Script and create a New Deployment.');
      setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      toast.error('Failed to copy script');
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testAppsScriptConnection(appsScriptUrl);
      setTestResult({ ok: res.ok, message: res.message });
      if (res.ok) {
        if (res.sheetUrl && !sheetUrl.trim()) {
          setSheetUrl(res.sheetUrl);
        }
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveOnly = async () => {
    try {
      await saveConfig.mutateAsync({
        sheet_url: normalizeGoogleSheetOpenUrl(sheetUrl),
        apps_script_url: appsScriptUrl,
        auto_sync_enabled: autoSync,
      });
      toast.success('Google Sheet sync settings saved.');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save sync settings');
    }
  };

  const handleSaveAndSync = async () => {
    if (!appsScriptUrl.trim()) {
      toast.error('Please enter your Google Apps Script Web App URL (/exec) first.');
      return;
    }
    if (!bills || bills.length === 0) {
      toast.error('No approved bills available to sync.');
      return;
    }

    try {
      const saved = await saveConfig.mutateAsync({
        sheet_url: normalizeGoogleSheetOpenUrl(sheetUrl),
        apps_script_url: appsScriptUrl,
        auto_sync_enabled: autoSync,
      });

      const res = await syncMutation.mutateAsync({
        bills,
        config: saved,
        sheetTitle,
      });

      toast.success(`Synced ${res.rowCount} collection bills to Google Sheet!`);

      if (res.sheetUrl) {
        setSheetUrl(res.sheetUrl);
        window.open(normalizeGoogleSheetOpenUrl(res.sheetUrl), '_blank', 'noopener,noreferrer');
      }
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to sync with Google Sheet');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            Google Sheet Auto-Sync Setup
          </DialogTitle>
          <DialogDescription>
            Connect your Google Sheet so collection bills automatically sync and open in English with Editor access.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-center justify-between text-xs bg-primary/5 border border-primary/20 rounded-lg px-3 py-2">
            <span className="font-medium text-foreground">
              Data ready to sync to tab <strong>"{sheetTitle}"</strong>:
            </span>
            <Badge variant={bills.length > 0 ? 'default' : 'destructive'}>
              {bills.length} approved bill{bills.length === 1 ? '' : 's'}
            </Badge>
          </div>

          <div className="space-y-2">
            <Label htmlFor="gsheet_url" className="font-bold">
              1. Google Sheet URL (Auto-opens in English Edit Mode)
            </Label>
            <Input
              id="gsheet_url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="apps_script_url" className="font-bold">
              2. Google Apps Script Web App URL (Must end with /exec)
            </Label>
            <div className="flex gap-2">
              <Input
                id="apps_script_url"
                value={appsScriptUrl}
                onChange={(e) => {
                  setAppsScriptUrl(e.target.value);
                  setTestResult(null);
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="font-mono text-xs flex-1"
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={isTesting || !appsScriptUrl.trim()}
                className="shrink-0"
              >
                {isTesting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Wifi className="h-4 w-4 mr-1.5" />}
                Test
              </Button>
            </div>
            {testResult && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  testResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-destructive/10 border-destructive/30 text-destructive'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-xl border bg-muted/20">
            <div className="space-y-0.5">
              <Label className="font-bold">Auto-Sync Collection Bills</Label>
              <p className="text-xs text-muted-foreground">
                Automatically sync approved collection bills to Google Sheet whenever bills are approved or updated.
              </p>
            </div>
            <Switch checked={autoSync} onCheckedChange={setAutoSync} />
          </div>

          {/* Editor Access & Language Fix Note */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs space-y-1.5">
            <p className="font-bold text-foreground">Important for Editor Access & Data Filling:</p>
            <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
              <li>
                In your Google Sheet, click <strong>Share → General access → Anyone with the link → Editor</strong> (so it opens with Editor permissions instead of View Only).
              </li>
              <li>
                In Apps Script, click <strong>Deploy → New deployment → Web app</strong>, set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then paste the <code>/exec</code> URL above.
              </li>
              <li>
                Sheets automatically open in <strong>English</strong> (<code>?hl=en</code>) directly on the populated tab.
              </li>
            </ul>
          </div>

          {config?.last_synced_at && (
            <div className="flex items-center justify-between text-xs text-muted-foreground bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
              <span>
                Last synced: <strong>{new Date(config.last_synced_at).toLocaleString()}</strong>
              </span>
              <Badge variant="outline" className="text-emerald-700 border-emerald-500/30">
                {config.last_synced_count || 0} rows
              </Badge>
            </div>
          )}

          {/* Setup Instructions & Unified Script */}
          <div className="rounded-xl border bg-slate-50 dark:bg-slate-900/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold">Unified Google Apps Script (Copy &amp; Redeploy)</h4>
                <p className="text-xs text-muted-foreground">
                  Works for both Collection Bills &amp; Daily Harvest &amp; Cost, fills the first tab cleanly, and sets Editor sharing.
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={handleCopyScript}>
                {copiedScript ? <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1.5" />}
                {copiedScript ? 'Copied' : 'Copy Apps Script'}
              </Button>
            </div>
            <pre className="text-[10px] leading-relaxed bg-slate-900 text-slate-100 p-3 rounded-lg overflow-x-auto max-h-40">
              {GOOGLE_APPS_SCRIPT_TEMPLATE}
            </pre>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={handleSaveOnly} disabled={saveConfig.isPending}>
            <Save className="h-4 w-4 mr-1.5" />
            Save Settings
          </Button>
          <Button
            type="button"
            onClick={handleSaveAndSync}
            disabled={syncMutation.isPending || saveConfig.isPending || bills.length === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            {syncMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-2" />
            )}
            Sync Now &amp; Open Sheet
            <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
