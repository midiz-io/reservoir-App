import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Loader2,
  Printer,
  BarChart3,
  Filter,
  FileDown,
  FileSpreadsheet,
  Link2,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Download,
  Wifi,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAssociationBills } from '@/hooks/useAssociationBills';
import { useEmployees } from '@/hooks/useEmployees';
import { useReservoirs } from '@/hooks/useReservoirs';
import { useLocations } from '@/hooks/useLocations';
import { useGoogleSheetSyncConfig } from '@/hooks/useGoogleSheetSync';
import {
  buildExcelLiveLinkFromSheetUrl,
  DAILY_HARVEST_EXCEL_APPS_SCRIPT,
  normalizeGoogleSheetOpenUrl,
  postCustomReportToGoogleSheet,
  testAppsScriptConnection,
} from '@/lib/googleSheetSync';
import { EXP_GRADING_OPTIONS } from '@/lib/gradingUtils';
import { cn } from '@/lib/utils';

const BASE_GRADE_COLUMNS = [
  { key: '250 Up', label: '250g Up' },
  { key: '250 Below', label: '250g below' },
  { key: 'Grade B', label: 'Grade B / Reject' },
  { key: 'Gal Isso', label: 'Gal isso' },
  { key: 'Live Freshwater Prawn', label: 'Live FW Prawn' },
] as const;

const EXP_GRADE_COLUMNS = EXP_GRADING_OPTIONS.map((g) => ({ key: g, label: g }));

const ALL_GRADE_KEYS = [
  ...BASE_GRADE_COLUMNS.map((c) => c.key),
  ...EXP_GRADE_COLUMNS.map((c) => c.key),
  'Other',
];

const EXCEL_LINK_STORAGE_KEY = 'reservoir_watch_daily_harvest_excel_link_v1';

function classifyGradeBucket(rawDescription: string): string {
  const desc = (rawDescription || '').trim();
  const lower = desc.toLowerCase().replace(/\s+/g, ' ');

  // Match explicit EXP gradings first so "250g up EXP" doesn't collide with regular "250 Up"
  if (lower.includes('600g up') || lower.includes('600 up')) return '600g up EXP';
  if (lower.includes('500g up') || lower.includes('500 up')) return '500g up EXP';
  if (lower.includes('400g up') || lower.includes('400 up')) return '400g up EXP';
  if (lower.includes('330g up') || lower.includes('330 up')) return '330g up EXP';
  if (lower.includes('250g up exp') || lower.includes('250 up exp')) return '250g up EXP';
  if (lower.includes('200g up') || lower.includes('200 up')) return '200g up EXP';
  if (lower.includes('150g up') || lower.includes('150 up')) return '150g up EXP';
  if (lower.includes('100g up') || lower.includes('100 up')) return '100g up EXP';
  if (lower === '100g >' || lower === '100g>' || lower.includes('100g >') || lower.includes('100 below')) return '100g >';

  // Standard grades
  if (lower.includes('250 up') || lower.includes('250g up') || lower.includes('1250g')) {
    return '250 Up';
  }
  if (lower.includes('250 below') || lower.includes('250g below')) {
    return '250 Below';
  }
  if (lower.includes('reject') || lower.includes('grade b')) {
    return 'Grade B';
  }
  if (lower.includes('gal isso') || lower.includes('galisso')) {
    return 'Gal Isso';
  }
  if (lower.includes('live')) {
    return 'Live Freshwater Prawn';
  }
  return 'Other';
}

function escapeHtml(val: string | number): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function HarvestDailyCostPage() {
  const [startDate, setStartDate] = useState<string>(new Date().toLocaleDateString('en-CA'));
  const [endDate, setEndDate] = useState<string>(new Date().toLocaleDateString('en-CA'));
  const [fieldOfficerId, setFieldOfficerId] = useState<string>('all');
  const [centerManagerId, setCenterManagerId] = useState<string>('all');
  const [locationId, setLocationId] = useState<string>('all');
  const [reservoirId, setReservoirId] = useState<string>('all');
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [showAllExpColumns, setShowAllExpColumns] = useState(false);

  // Excel Live Link Dialog State
  const [isExcelLinkOpen, setIsExcelLinkOpen] = useState(false);
  const [linkedSheetUrl, setLinkedSheetUrl] = useState('');
  const [appsScriptUrl, setAppsScriptUrl] = useState('');
  const [syncAllApproved, setSyncAllApproved] = useState(true);
  const [isSyncingExcel, setIsSyncingExcel] = useState(false);
  const [isTestingScript, setIsTestingScript] = useState(false);
  const [scriptTestResult, setScriptTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedFeedUrl, setCopiedFeedUrl] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(EXCEL_LINK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.sheetUrl) setLinkedSheetUrl(parsed.sheetUrl);
        if (parsed.appsScriptUrl) setAppsScriptUrl(parsed.appsScriptUrl);
      }
    } catch {
      // ignore
    }
  }, []);

  const persistExcelConfig = (nextSheetUrl: string, nextScriptUrl: string) => {
    try {
      localStorage.setItem(
        EXCEL_LINK_STORAGE_KEY,
        JSON.stringify({ sheetUrl: nextSheetUrl.trim(), appsScriptUrl: nextScriptUrl.trim() })
      );
    } catch {
      // ignore
    }
  };

  const { data: bills, isLoading: billsLoading } = useAssociationBills();
  const { data: employees } = useEmployees();
  const { data: reservoirs } = useReservoirs();
  const { data: locations } = useLocations();
  const { data: globalSheetConfig } = useGoogleSheetSyncConfig();

  useEffect(() => {
    if (globalSheetConfig) {
      setLinkedSheetUrl((prev) => prev || globalSheetConfig.sheet_url || '');
      setAppsScriptUrl((prev) => prev || globalSheetConfig.apps_script_url || '');
    }
  }, [globalSheetConfig]);

  const centerManagers = useMemo(() => {
    if (!employees) return [];
    const managers = employees.filter(
      (e: any) =>
        e.role === 'super_admin' ||
        e.role === 'manager' ||
        (Array.isArray(e.assigned_locations) && e.assigned_locations.length > 0)
    );
    return managers.length > 0 ? managers : employees;
  }, [employees]);

  const mapBillToReportRow = (bill: any) => {
    const items = Array.isArray(bill.items) ? bill.items : [];
    const pivotedItems: Record<string, number> = {};
    ALL_GRADE_KEYS.forEach((k) => {
      pivotedItems[k] = 0;
    });

    let totalKg = 0;
    items.forEach((item: any) => {
      const bucket = classifyGradeBucket(item.description || '');
      const qty = Number(item.qty) || 0;
      pivotedItems[bucket] = (pivotedItems[bucket] || 0) + qty;
      totalKg += qty;
    });

    return {
      id: bill.id,
      date: (bill.bill_date || '').split('T')[0],
      reservoir_name: bill.reservoirs?.name || '—',
      collector: bill.supplier_name || '—',
      field_officer: bill.employees?.full_name || '—',
      box_no: bill.box_number || '—',
      tag_no: bill.sealing_tag_number || '—',
      bill_no: bill.bill_no || '—',
      ...pivotedItems,
      total_kg: totalKg,
      amount: Number(bill.total) || 0,
    };
  };

  const allApprovedReportData = useMemo(() => {
    if (!bills) return [];
    return bills
      .filter((bill: any) => bill.status === 'approved')
      .map(mapBillToReportRow);
  }, [bills]);

  const reportData = useMemo(() => {
    if (!bills) return [];

    const filteredBills = bills.filter((bill: any) => {
      const dateStr = (bill.bill_date || '').split('T')[0];
      if (!dateStr) return false;
      const billDate = new Date(dateStr);
      const start = new Date(startDate);
      const end = new Date(endDate);

      billDate.setHours(0, 0, 0, 0);
      start.setHours(0, 0, 0, 0);
      end.setHours(0, 0, 0, 0);

      const isApproved = bill.status === 'approved';
      const dateMatch = billDate >= start && billDate <= end;
      const officerMatch = fieldOfficerId === 'all' || bill.field_officer_employee_id === fieldOfficerId;
      const managerMatch =
        centerManagerId === 'all' ||
        bill.reviewed_by === centerManagerId ||
        employees?.find((e: any) => e.id === centerManagerId)?.user_id === bill.reviewed_by ||
        bill.field_officer_employee_id === centerManagerId;

      const reservoir = reservoirs?.find((r: any) => r.id === bill.reservoir_id);
      const locationMatch = locationId === 'all' || reservoir?.location_id === locationId;
      const resMatch = reservoirId === 'all' || bill.reservoir_id === reservoirId;

      return isApproved && dateMatch && officerMatch && managerMatch && locationMatch && resMatch;
    });

    return filteredBills.map(mapBillToReportRow);
  }, [bills, startDate, endDate, fieldOfficerId, centerManagerId, locationId, reservoirId, reservoirs, employees]);

  const totals = useMemo(() => {
    const res: Record<string, number> & { totalQty: number; totalAmount: number } = {
      totalQty: 0,
      totalAmount: 0,
    };
    ALL_GRADE_KEYS.forEach((k) => {
      res[k] = 0;
    });

    reportData.forEach((row: any) => {
      ALL_GRADE_KEYS.forEach((k) => {
        res[k] += Number(row[k]) || 0;
      });
      res.totalQty += row.total_kg;
      res.totalAmount += row.amount;
    });
    return res;
  }, [reportData]);

  // Visible grade columns: standard grades + any EXP grades that have > 0 qty (or all EXP grades when toggled) + Other
  const visibleGradeColumns = useMemo(() => {
    const activeExp = showAllExpColumns
      ? EXP_GRADE_COLUMNS
      : EXP_GRADE_COLUMNS.filter((c) => (totals[c.key] || 0) > 0);
    return [...BASE_GRADE_COLUMNS, ...activeExp, { key: 'Other', label: 'Other' }];
  }, [showAllExpColumns, totals]);

  const buildTabularExport = (sourceRows: any[] = reportData) => {
    const srcTotals: Record<string, number> & { totalQty: number; totalAmount: number } = {
      totalQty: 0,
      totalAmount: 0,
    };
    ALL_GRADE_KEYS.forEach((k) => {
      srcTotals[k] = 0;
    });
    sourceRows.forEach((row: any) => {
      ALL_GRADE_KEYS.forEach((k) => {
        srcTotals[k] += Number(row[k]) || 0;
      });
      srcTotals.totalQty += row.total_kg;
      srcTotals.totalAmount += row.amount;
    });

    const cols = showAllExpColumns
      ? [...BASE_GRADE_COLUMNS, ...EXP_GRADE_COLUMNS, { key: 'Other', label: 'Other' }]
      : [
          ...BASE_GRADE_COLUMNS,
          ...EXP_GRADE_COLUMNS.filter((c) => (srcTotals[c.key] || 0) > 0),
          { key: 'Other', label: 'Other' },
        ];

    const headers = [
      'Date',
      'Reservoir',
      'Collector',
      'Field Officer',
      'Box No',
      'Sealing Tag No',
      'Bill No',
      ...cols.map((c) => c.label),
      'Total KG',
      'Amount (LKR)',
    ];

    const rows: Array<Array<string | number>> = sourceRows.map((row: any) => [
      row.date,
      row.reservoir_name,
      row.collector,
      row.field_officer,
      row.box_no,
      row.tag_no,
      row.bill_no,
      ...cols.map((c) => Number((row[c.key] || 0).toFixed(3))),
      Number(row.total_kg.toFixed(3)),
      Number(row.amount.toFixed(2)),
    ]);

    const totalsRow: Array<string | number> = [
      'TOTALS',
      '',
      '',
      '',
      '',
      '',
      '',
      ...cols.map((c) => Number((srcTotals[c.key] || 0).toFixed(3))),
      Number(srcTotals.totalQty.toFixed(3)),
      Number(srcTotals.totalAmount.toFixed(2)),
    ];

    return { headers, rows, totalsRow };
  };

  const handleExportExcel = () => {
    if (reportData.length === 0) {
      toast.error('No harvest data to export for the selected filters.');
      return;
    }
    const { headers, rows, totalsRow } = buildTabularExport();
    const numericStartIndex = 7;

    const theadHtml = `<tr>${headers
      .map(
        (h) =>
          `<th style="background:#1e3a5f;color:#ffffff;font-weight:bold;border:1px solid #000;padding:6px;text-align:center;">${escapeHtml(
            h
          )}</th>`
      )
      .join('')}</tr>`;

    const tbodyHtml = rows
      .map(
        (r) =>
          `<tr>${r
            .map((val, idx) => {
              const isNum = idx >= numericStartIndex;
              const style = isNum
                ? 'border:1px solid #888;padding:5px;text-align:right;mso-number-format:"0.000";'
                : 'border:1px solid #888;padding:5px;text-align:left;mso-number-format:"\\@";';
              const finalStyle =
                idx === headers.length - 1
                  ? 'border:1px solid #888;padding:5px;text-align:right;mso-number-format:"#,##0.00";font-weight:bold;'
                  : style;
              return `<td style="${finalStyle}">${escapeHtml(val)}</td>`;
            })
            .join('')}</tr>`
      )
      .join('');

    const tfootHtml = `<tr>${totalsRow
      .map((val, idx) => {
        const isNum = idx >= numericStartIndex;
        const style = isNum
          ? 'background:#e2efda;font-weight:bold;border:1px solid #000;padding:6px;text-align:right;'
          : 'background:#e2efda;font-weight:bold;border:1px solid #000;padding:6px;text-align:left;';
        return `<td style="${style}">${escapeHtml(val)}</td>`;
      })
      .join('')}</tr>`;

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Daily Harvest & Cost</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
</head>
<body>
<h3>DAILY HARVEST AND COST (${escapeHtml(startDate)} to ${escapeHtml(endDate)})</h3>
<table>
<thead>${theadHtml}</thead>
<tbody>${tbodyHtml}${tfootHtml}</tbody>
</table>
</body>
</html>`;

    const blob = new Blob(['\ufeff', html], {
      type: 'application/vnd.ms-excel;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Daily_Harvest_Cost_${startDate}_to_${endDate}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Excel file downloaded!');
  };

  const handleExportCSV = () => {
    if (reportData.length === 0) {
      toast.error('No harvest data to export for the selected filters.');
      return;
    }
    const { headers, rows, totalsRow } = buildTabularExport();
    const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const csvLines = [
      headers.map(csvCell).join(','),
      ...rows.map((r) => r.map(csvCell).join(',')),
      totalsRow.map(csvCell).join(','),
    ].join('\n');

    const blob = new Blob(['\ufeff', csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Daily_Harvest_Cost_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV file downloaded!');
  };

  const handleCopyForExcel = async () => {
    if (reportData.length === 0) {
      toast.error('No data to copy.');
      return;
    }
    const { headers, rows, totalsRow } = buildTabularExport();
    const tsv = [
      headers.join('\t'),
      ...rows.map((r) => r.join('\t')),
      totalsRow.join('\t'),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      toast.success('Table copied! Press Ctrl+V directly inside Microsoft Excel.');
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const excelLiveCsvUrl = useMemo(
    () => buildExcelLiveLinkFromSheetUrl(linkedSheetUrl, 'csv'),
    [linkedSheetUrl]
  );

  const excelLiveXlsxUrl = useMemo(
    () => buildExcelLiveLinkFromSheetUrl(linkedSheetUrl, 'xlsx'),
    [linkedSheetUrl]
  );

  const rowsSelectedForSync = useMemo(() => {
    if (syncAllApproved) return allApprovedReportData;
    return reportData;
  }, [syncAllApproved, allApprovedReportData, reportData]);

  const handleTestAppsScript = async () => {
    setIsTestingScript(true);
    setScriptTestResult(null);
    try {
      const res = await testAppsScriptConnection(appsScriptUrl);
      setScriptTestResult({ ok: res.ok, message: res.message });
      if (res.ok) {
        if (res.sheetUrl && !linkedSheetUrl.trim()) {
          setLinkedSheetUrl(res.sheetUrl);
          persistExcelConfig(res.sheetUrl, appsScriptUrl);
        }
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setIsTestingScript(false);
    }
  };

  const handleSyncToLinkedSheet = async () => {
    if (!appsScriptUrl.trim()) {
      toast.error('Please enter your Google Apps Script Web App URL (/exec) first.');
      return;
    }
    if (rowsSelectedForSync.length === 0) {
      toast.error('No approved bills to sync for the selected scope. Turn on "Sync All Approved Bills" or widen your date range.');
      return;
    }

    const normalizedInputSheet = normalizeGoogleSheetOpenUrl(linkedSheetUrl);
    persistExcelConfig(normalizedInputSheet, appsScriptUrl);
    setIsSyncingExcel(true);
    try {
      const { headers, rows, totalsRow } = buildTabularExport(rowsSelectedForSync);
      const res = await postCustomReportToGoogleSheet(
        appsScriptUrl,
        'Daily Harvest & Cost',
        headers,
        [...rows, totalsRow]
      );

      // Prefer exact tab URL (#gid=...) returned by Apps Script (always English ?hl=en)
      const targetUrl = normalizeGoogleSheetOpenUrl(res.sheetUrl || normalizedInputSheet);
      if (targetUrl) {
        setLinkedSheetUrl(targetUrl);
        persistExcelConfig(targetUrl, appsScriptUrl);
      }
      toast.success(`Synced ${rowsSelectedForSync.length} harvest rows to your linked spreadsheet!`);
      if (targetUrl) {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to sync with spreadsheet');
    } finally {
      setIsSyncingExcel(false);
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(DAILY_HARVEST_EXCEL_APPS_SCRIPT);
      setCopiedScript(true);
      toast.success('Apps Script copied! Paste into Extensions → Apps Script in Google Sheets.');
      setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      toast.error('Failed to copy script');
    }
  };

  const handleCopyFeedUrl = async (urlToCopy: string) => {
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedFeedUrl(true);
      toast.success('Live Excel Web URL copied! Use Excel → Data → From Web to link.');
      setTimeout(() => setCopiedFeedUrl(false), 3000);
    } catch {
      toast.error('Failed to copy URL');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="animate-fade-in">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 print:hidden">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground">Daily Harvest and Cost</h1>
          <p className="text-muted-foreground">Comprehensive report of daily harvest items and costs</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => setIsExcelLinkOpen(true)}
            className="border-emerald-500/30 bg-emerald-500/5 text-emerald-700 hover:bg-emerald-500/10 font-semibold"
          >
            <Link2 className="h-4 w-4 mr-2" />
            Link to Excel
          </Button>
          <Button variant="outline" onClick={handleExportExcel}>
            <FileSpreadsheet className="h-4 w-4 mr-2 text-emerald-600" />
            Export Excel
          </Button>
          <Button variant="outline" onClick={() => setIsPreviewMode(!isPreviewMode)}>
            {isPreviewMode ? <Filter className="h-4 w-4 mr-2" /> : <BarChart3 className="h-4 w-4 mr-2" />}
            {isPreviewMode ? 'Edit Filters' : 'Preview Summary'}
          </Button>
        </div>
      </div>

      <div className={cn('grid grid-cols-1 lg:grid-cols-4 gap-6 mb-8 print:hidden', isPreviewMode && 'lg:grid-cols-1')}>
        {!isPreviewMode && (
          <Card className="lg:col-span-3">
            <CardHeader className="pb-3 border-b border-border/50">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base">Report Filters</CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="show-all-exp"
                    checked={showAllExpColumns}
                    onCheckedChange={setShowAllExpColumns}
                  />
                  <Label htmlFor="show-all-exp" className="text-xs cursor-pointer">
                    Show all EXP grading columns
                  </Label>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="space-y-2">
                  <Label>Start Date</Label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>

                <div className="space-y-2">
                  <Label>End Date</Label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Location (Center)</Label>
                  <Select value={locationId} onValueChange={setLocationId}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Centers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Centers</SelectItem>
                      {locations?.map((l: any) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Field Officer</Label>
                  <Select value={fieldOfficerId} onValueChange={setFieldOfficerId}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Officers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Officers</SelectItem>
                      {employees?.map((e: any) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Reservoir</Label>
                  <Select value={reservoirId} onValueChange={setReservoirId}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Reservoirs" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Reservoirs</SelectItem>
                      {reservoirs?.map((r: any) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Center Manager</Label>
                  <Select value={centerManagerId} onValueChange={setCenterManagerId}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Managers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Managers</SelectItem>
                      {centerManagers?.map((m: any) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card className={cn(isPreviewMode ? 'w-full' : 'w-full', 'print:hidden')}>
          <CardHeader className="pb-3 border-b border-border/50">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">Summary Preview</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-4">
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {visibleGradeColumns.map((col) => (
                  <div key={col.key} className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{col.label}</span>
                    <span className="font-medium">{(totals[col.key] || 0).toFixed(3)} kg</span>
                  </div>
                ))}
              </div>
              <div className="pt-4 border-t border-border/50 space-y-2">
                <div className="flex justify-between text-sm font-bold">
                  <span>Total Qty</span>
                  <span>{totals.totalQty.toFixed(3)} kg</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-primary">
                  <span>Total Amount</span>
                  <span>Rs. {totals.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div id="report-printable" className="bg-white p-6 rounded-lg shadow-sm border border-border print:shadow-none print:border-none print:p-0">
        <header className="flex flex-col items-center mb-8 border-b-2 border-black pb-4 text-center relative">
          <div className="absolute top-0 right-0 flex items-center gap-2 print:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-primary/5 hover:bg-primary/10 border-primary/20 text-primary transition-all duration-200"
                >
                  <FileDown className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={handleExportExcel}>
                  <FileSpreadsheet className="h-4 w-4 mr-2 text-emerald-600" />
                  Download Excel (.xls)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportCSV}>
                  <Download className="h-4 w-4 mr-2 text-sky-600" />
                  Download CSV (Excel)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleCopyForExcel}>
                  <Copy className="h-4 w-4 mr-2 text-violet-600" />
                  Copy Table for Excel
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setIsExcelLinkOpen(true)}>
                  <Link2 className="h-4 w-4 mr-2 text-emerald-700" />
                  Link Live to Excel / Sheet
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handlePrint}>
                  <Printer className="h-4 w-4 mr-2 text-slate-600" />
                  Print / Save PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <h2 className="text-2xl font-bold uppercase">Daily Harvest and Cost</h2>
          <div className="flex gap-4 mt-2 text-sm font-semibold">
            <span>
              Period: {new Date(startDate).toLocaleDateString()} - {new Date(endDate).toLocaleDateString()}
            </span>
          </div>
        </header>

        {billsLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : reportData.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground">
            No harvest data found for the selected criteria.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-[10px]">
                <thead>
                  <tr className="bg-slate-50 print:bg-transparent">
                    <th className="border border-black p-1 text-left">Date</th>
                    <th className="border border-black p-1 text-left">Reservoir</th>
                    <th className="border border-black p-1 text-left">Collector</th>
                    <th className="border border-black p-1 text-left">Field Officer</th>
                    <th className="border border-black p-1 text-left">Box No</th>
                    <th className="border border-black p-1 text-left">Sealing Tag No</th>
                    <th className="border border-black p-1 text-left">Bill No</th>
                    {visibleGradeColumns.map((col) => (
                      <th key={col.key} className="border border-black p-1 text-right whitespace-nowrap">
                        {col.label}
                      </th>
                    ))}
                    <th className="border border-black p-1 text-right bg-slate-100 font-bold">Total KG</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.map((row: any, idx: number) => (
                    <tr key={idx}>
                      <td className="border border-black p-1 whitespace-nowrap">{row.date}</td>
                      <td className="border border-black p-1">{row.reservoir_name}</td>
                      <td className="border border-black p-1">{row.collector}</td>
                      <td className="border border-black p-1">{row.field_officer}</td>
                      <td className="border border-black p-1">{row.box_no}</td>
                      <td className="border border-black p-1">{row.tag_no}</td>
                      <td className="border border-black p-1">{row.bill_no}</td>
                      {visibleGradeColumns.map((col) => (
                        <td key={col.key} className="border border-black p-1 text-right">
                          {(row[col.key] || 0).toFixed(3)}
                        </td>
                      ))}
                      <td className="border border-black p-1 text-right font-bold bg-slate-50">
                        {row.total_kg.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold bg-slate-100 print:bg-transparent">
                    <td colSpan={7} className="border border-black p-1 text-right">
                      TOTALS
                    </td>
                    {visibleGradeColumns.map((col) => (
                      <td key={col.key} className="border border-black p-1 text-right">
                        {(totals[col.key] || 0).toFixed(3)}
                      </td>
                    ))}
                    <td className="border border-black p-1 text-right">{totals.totalQty.toFixed(3)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-12 hidden print:grid grid-cols-2 gap-20">
              <div className="text-center">
                <div className="border-t border-black border-dotted pt-1 mt-8 text-xs font-semibold">
                  Field Officer Signature
                </div>
              </div>
              <div className="text-center">
                <div className="border-t border-black border-dotted pt-1 mt-8 text-xs font-semibold">
                  Manager Signature
                </div>
              </div>
            </div>

            <div className="mt-8 hidden print:block text-[8px] text-muted-foreground text-right italic">
              Report generated on: {new Date().toLocaleString()}
            </div>
          </>
        )}
      </div>

      {/* Link to Excel / Live Spreadsheet Dialog */}
      <Dialog open={isExcelLinkOpen} onOpenChange={setIsExcelLinkOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              Link Daily Harvest & Cost to Excel
            </DialogTitle>
            <DialogDescription>
              Export directly to Microsoft Excel or connect a live spreadsheet feed so Excel refreshes automatically via Data → From Web.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Quick Direct Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Button type="button" variant="outline" onClick={handleExportExcel} className="justify-start">
                <FileSpreadsheet className="h-4 w-4 mr-2 text-emerald-600" />
                Download .xls
              </Button>
              <Button type="button" variant="outline" onClick={handleExportCSV} className="justify-start">
                <Download className="h-4 w-4 mr-2 text-sky-600" />
                Download .csv
              </Button>
              <Button type="button" variant="outline" onClick={handleCopyForExcel} className="justify-start">
                <Copy className="h-4 w-4 mr-2 text-violet-600" />
                Copy for Excel
              </Button>
            </div>

            {/* Live Sync + Microsoft Excel Data -> From Web */}
            <div className="rounded-xl border p-4 space-y-4 bg-muted/20">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-sm font-bold">Live Link to Microsoft Excel / Google Sheet</h4>
                <Badge variant={rowsSelectedForSync.length > 0 ? 'outline' : 'destructive'} className="text-emerald-700 border-emerald-500/30">
                  {rowsSelectedForSync.length} rows ready to sync
                </Badge>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border bg-background">
                <div className="space-y-0.5">
                  <Label htmlFor="dhc-sync-all" className="text-xs font-bold cursor-pointer">
                    Sync All Approved Bills ({allApprovedReportData.length} rows)
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Turn off to sync only the filtered date range ({reportData.length} rows).
                  </p>
                </div>
                <Switch
                  id="dhc-sync-all"
                  checked={syncAllApproved}
                  onCheckedChange={setSyncAllApproved}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="dhc_sheet_url" className="text-xs font-bold">
                  1. Google Sheet URL (Opens in English Edit Mode)
                </Label>
                <Input
                  id="dhc_sheet_url"
                  value={linkedSheetUrl}
                  onChange={(e) => {
                    setLinkedSheetUrl(e.target.value);
                    persistExcelConfig(e.target.value, appsScriptUrl);
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="dhc_script_url" className="text-xs font-bold">
                  2. Google Apps Script Web App URL (Must end with /exec)
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="dhc_script_url"
                    value={appsScriptUrl}
                    onChange={(e) => {
                      setAppsScriptUrl(e.target.value);
                      setScriptTestResult(null);
                      persistExcelConfig(linkedSheetUrl, e.target.value);
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="font-mono text-xs flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleTestAppsScript}
                    disabled={isTestingScript || !appsScriptUrl.trim()}
                    className="shrink-0"
                  >
                    {isTestingScript ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Wifi className="h-4 w-4 mr-1.5" />}
                    Test
                  </Button>
                </div>
                {scriptTestResult && (
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                      scriptTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                        : 'bg-destructive/10 border-destructive/30 text-destructive'
                    }`}
                  >
                    {scriptTestResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <span>{scriptTestResult.message}</span>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1">
                <p className="font-bold text-foreground">For Editor Access &amp; English UI:</p>
                <p className="text-muted-foreground">
                  In Google Sheets click <strong>Share → General access → Anyone with the link → Editor</strong>. In Apps Script deploy as <strong>Web app</strong> with <strong>Execute as: Me</strong> &amp; <strong>Who has access: Anyone</strong>.
                </p>
              </div>

              {excelLiveCsvUrl && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    Microsoft Excel Live Link URL (Open Excel → Data → From Web → Paste):
                  </p>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={excelLiveCsvUrl}
                      className="font-mono text-xs bg-background"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopyFeedUrl(excelLiveCsvUrl)}
                    >
                      {copiedFeedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                  {excelLiveXlsxUrl && (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                      <span>Or download live .xlsx workbook directly:</span>
                      <a
                        href={excelLiveXlsxUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary underline font-semibold inline-flex items-center gap-1"
                      >
                        Open Live .xlsx <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-lg border bg-slate-50 dark:bg-slate-900/50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold">
                    One-Time Setup: Google Sheet → Extensions → Apps Script → Paste & Deploy as Web App
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={handleCopyAppsScript}>
                    {copiedScript ? (
                      <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 mr-1" />
                    )}
                    {copiedScript ? 'Copied' : 'Copy Script'}
                  </Button>
                </div>
                <pre className="text-[10px] leading-relaxed bg-slate-900 text-slate-100 p-2.5 rounded overflow-x-auto max-h-32">
                  {DAILY_HARVEST_EXCEL_APPS_SCRIPT}
                </pre>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsExcelLinkOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              onClick={handleSyncToLinkedSheet}
              disabled={isSyncingExcel || !appsScriptUrl.trim() || rowsSelectedForSync.length === 0}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              {isSyncingExcel ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Sync Report to Linked Sheet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <style>{`
        @media print {
          @page {
            size: landscape;
            margin: 10mm;
          }
          body {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #report-printable {
            width: 100%;
            display: block !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }
          table {
            font-size: 9pt;
            width: 100% !important;
            border-collapse: collapse !important;
          }
          th, td {
            border: 1pt solid black !important;
            padding: 4px !important;
          }
          .print\\:hidden { display: none !important; }
        }
      `}</style>
    </div>
  );
}
