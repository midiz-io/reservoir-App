import { supabase } from '@/integrations/supabase/client';

const LOCAL_CONFIG_KEY = 'reservoir_watch_gsheet_sync_config';

export interface GoogleSheetSyncConfig {
  id?: string;
  config_key: string;
  sheet_url: string;
  apps_script_url: string;
  auto_sync_enabled: boolean;
  last_synced_at: string | null;
  last_synced_count: number | null;
}

export interface ValuationSheetRow {
  date: string;
  reservoir: string;
  collector: string;
  fieldOfficer: string;
  billNo: string;
  billReceived: string;
  qty250: number;
  rate250: number;
  val250: number;
  qty150: number;
  rate150: number;
  val150: number;
  qtyRej: number;
  rateRej: number;
  valRej: number;
  qtyGalIsso: number;
  rateGalIsso: number;
  valGalIsso: number;
  otherQty: number;
  totalQty: number;
  totalVal: number;
}

export const VALUATION_SHEET_HEADERS = [
  'Date',
  'Reservoir',
  'Collector',
  'Field Officer',
  'Bill n',
  'Bill Received',
  '250g up EXP',
  '250g up Rate',
  'Value',
  '150g up EXP',
  '150g up Rate',
  'Value',
  'Rej',
  'Reject Rate',
  'Value',
  'Gal isso',
  'Rate',
  'Value',
  'Other',
  'Total Qty',
  'Value',
];

/**
 * Normalizes any Google Spreadsheet URL so it:
 * 1. Opens in English UI (?hl=en) instead of Sinhala/local browser language
 * 2. Opens in /edit mode (never /view, /preview, or /pubhtml)
 * 3. Preserves the target tab gid (#gid=...)
 */
export function normalizeGoogleSheetOpenUrl(rawUrl: string | null | undefined): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  try {
    const u = new URL(trimmed);
    if (!u.hostname.includes('docs.google.com') || !u.pathname.includes('/spreadsheets/d/')) {
      return trimmed;
    }

    // Ensure /edit path (convert /view, /preview, /pubhtml, /copy, or bare spreadsheet ID)
    const idMatch = u.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (idMatch) {
      u.pathname = `/spreadsheets/d/${idMatch[1]}/edit`;
    }

    // Force English Google Sheets UI
    u.searchParams.set('hl', 'en');
    // Remove view-only / sharing hints if present
    u.searchParams.delete('usp');

    // Sync gid query param with hash gid when hash has gid
    const hashGid = u.hash.match(/gid=(\d+)/);
    if (hashGid) {
      u.searchParams.set('gid', hashGid[1]);
    } else if (u.searchParams.get('gid')) {
      u.hash = `gid=${u.searchParams.get('gid')}`;
    }

    return u.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Validates that the user pasted a real deployed Google Apps Script Web App /exec URL.
 */
export function validateAppsScriptUrl(rawUrl: string): string | null {
  const url = (rawUrl || '').trim();
  if (!url) {
    return 'Please enter your Google Apps Script Web App URL.';
  }
  if (url.includes('docs.google.com/spreadsheets')) {
    return 'You pasted the Google Sheet URL in the Apps Script box. Please paste the deployed Apps Script Web App URL (starts with https://script.google.com/macros/s/.../exec).';
  }
  if (!url.startsWith('https://script.google.com/')) {
    return 'Invalid Apps Script URL. It must start with https://script.google.com/macros/s/.../exec';
  }
  if (url.endsWith('/dev')) {
    return 'You pasted a /dev test URL. Please deploy as a Web App and paste the /exec URL instead.';
  }
  if (!url.includes('/exec')) {
    return 'Apps Script URL must be the deployed Web App URL ending with /exec.';
  }
  return null;
}

/**
 * Tests the Apps Script Web App URL via GET (doGet) to verify deployment & access ("Anyone").
 */
export async function testAppsScriptConnection(appsScriptUrl: string): Promise<{
  ok: boolean;
  sheetUrl?: string;
  message: string;
}> {
  const validationErr = validateAppsScriptUrl(appsScriptUrl);
  if (validationErr) {
    return { ok: false, message: validationErr };
  }

  try {
    const res = await fetch(appsScriptUrl.trim(), {
      method: 'GET',
      redirect: 'follow',
    });
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (json.ok) {
        return {
          ok: true,
          sheetUrl: json.sheetUrl ? normalizeGoogleSheetOpenUrl(json.sheetUrl) : undefined,
          message: 'Connected! Apps Script Web App is live and ready to write data.',
        };
      }
      return { ok: false, message: json.error || 'Apps Script returned an error.' };
    } catch {
      if (text.toLowerCase().includes('accounts.google.com') || text.toLowerCase().includes('sign in')) {
        return {
          ok: false,
          message:
            'Apps Script requires Google sign-in. Redeploy it with "Execute as: Me" and "Who has access: Anyone".',
        };
      }
      return {
        ok: false,
        message:
          'Apps Script responded, but did not return JSON. Make sure you pasted the latest ReservoirApp script (with doGet & doPost) and created a New Deployment.',
      };
    }
  } catch {
    return {
      ok: false,
      message:
        'Connection blocked by CORS/auth. In Apps Script, click Deploy → Manage deployments → Edit → New version → ensure "Execute as: Me" and "Who has access: Anyone".',
    };
  }
}

export function formatSheetDate(rawDate: string | null | undefined): string {
  if (!rawDate) return '';
  const datePart = rawDate.split('T')[0];
  const parts = datePart.split('-').map(Number);
  const d =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date(datePart);
  if (isNaN(d.getTime())) return datePart;
  const day = d.getDate();
  const mon = d.toLocaleString('en-US', { month: 'short' });
  const yr = d.getFullYear();
  return `${day} ${mon} ${yr}`;
}

export function buildValuationSheetRows(bills: any[]): ValuationSheetRow[] {
  const sorted = [...(bills || [])].sort((a, b) =>
    (a.bill_date || '').localeCompare(b.bill_date || '')
  );

  return sorted.map((bill: any) => {
    let items = bill.items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];

    let qty250 = 0;
    let val250 = 0;
    let rate250 = 0;

    let qty150 = 0;
    let val150 = 0;
    let rate150 = 0;

    let qtyRej = 0;
    let valRej = 0;
    let rateRej = 0;

    let qtyGalIsso = 0;
    let valGalIsso = 0;
    let rateGalIsso = 0;

    let otherQty = 0;
    let otherVal = 0;

    items.forEach((it: any) => {
      const desc = (it.description || '').toLowerCase().trim();
      const qty = Number(it.qty) || 0;
      const price = Number(it.unit_price) || 0;
      const amt = Number(it.line_total || qty * price) || 0;

      if (
        desc.includes('250 up') ||
        desc.includes('250g up') ||
        desc.includes('250g exp') ||
        desc.includes('250 exp') ||
        desc.includes('1250g') ||
        desc.includes('>250')
      ) {
        qty250 += qty;
        val250 += amt;
        if (price > 0) rate250 = price;
      } else if (
        desc.includes('150 up') ||
        desc.includes('150g up') ||
        desc.includes('150g exp') ||
        desc.includes('250 below') ||
        desc.includes('250g below') ||
        desc.includes('150g')
      ) {
        qty150 += qty;
        val150 += amt;
        if (price > 0) rate150 = price;
      } else if (
        desc.includes('rej') ||
        desc.includes('reject') ||
        desc.includes('grade b') ||
        desc.includes('b grade')
      ) {
        qtyRej += qty;
        valRej += amt;
        if (price > 0) rateRej = price;
      } else if (
        desc.includes('gal isso') ||
        desc.includes('galisso') ||
        desc.includes('gal_isso')
      ) {
        qtyGalIsso += qty;
        valGalIsso += amt;
        if (price > 0) rateGalIsso = price;
      } else {
        otherQty += qty;
        otherVal += amt;
      }
    });

    if (rate250 === 0 && qty250 > 0 && val250 > 0) rate250 = val250 / qty250;
    if (rate150 === 0 && qty150 > 0 && val150 > 0) rate150 = val150 / qty150;
    if (rateRej === 0 && qtyRej > 0 && valRej > 0) rateRej = valRej / qtyRej;
    if (rateGalIsso === 0 && qtyGalIsso > 0 && valGalIsso > 0) rateGalIsso = valGalIsso / qtyGalIsso;

    const totalQty = qty250 + qty150 + qtyRej + qtyGalIsso + otherQty;
    const totalVal = val250 + val150 + valRej + valGalIsso + otherVal;

    return {
      date: formatSheetDate(bill.bill_date),
      reservoir: bill.reservoirs?.name || '—',
      collector: bill.supplier_name || bill.purchaser_name || '—',
      fieldOfficer: bill.employees?.full_name || '—',
      billNo: bill.bill_no || '—',
      billReceived: bill.status === 'approved' ? 'Yes' : bill.status || 'Pending',
      qty250,
      rate250,
      val250,
      qty150,
      rate150,
      val150,
      qtyRej,
      rateRej,
      valRej,
      qtyGalIsso,
      rateGalIsso,
      valGalIsso,
      otherQty,
      totalQty,
      totalVal,
    };
  });
}

export function getCachedSheetSyncConfig(): GoogleSheetSyncConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setCachedSheetSyncConfig(config: GoogleSheetSyncConfig) {
  try {
    localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export async function fetchSheetSyncConfig(): Promise<GoogleSheetSyncConfig> {
  const db = supabase as any;
  try {
    const { data, error } = await db
      .from('google_sheet_sync_configs')
      .select('*')
      .eq('config_key', 'collection_bills')
      .maybeSingle();
    if (!error && data) {
      setCachedSheetSyncConfig(data);
      return data as GoogleSheetSyncConfig;
    }
  } catch {
    // fallback to cache
  }
  return (
    getCachedSheetSyncConfig() || {
      config_key: 'collection_bills',
      sheet_url: '',
      apps_script_url: '',
      auto_sync_enabled: true,
      last_synced_at: null,
      last_synced_count: 0,
    }
  );
}

async function sendPayloadToAppsScript(
  appsScriptUrl: string,
  payload: Record<string, any>,
  expectedRows: number
): Promise<{ sheetUrl?: string; rowCount: number }> {
  const validationErr = validateAppsScriptUrl(appsScriptUrl);
  if (validationErr) {
    throw new Error(validationErr);
  }

  let res: Response;
  try {
    // text/plain avoids CORS preflight; deployed Web App ("Anyone") returns readable JSON with CORS headers
    res = await fetch(appsScriptUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Failed to reach Google Apps Script (CORS/access blocked). In Google Sheets → Extensions → Apps Script → Deploy → New deployment → Web app, set "Execute as: Me" and "Who has access: Anyone", then paste the /exec URL.'
    );
  }

  const responseText = await res.text();
  if (!res.ok) {
    throw new Error(`Google Sheet sync failed (HTTP ${res.status}). Check your Apps Script deployment.`);
  }

  let json: any = null;
  try {
    json = JSON.parse(responseText);
  } catch {
    if (responseText.toLowerCase().includes('accounts.google.com') || responseText.toLowerCase().includes('sign in')) {
      throw new Error(
        'Google Apps Script requires login. Redeploy it with "Who has access: Anyone" so ReservoirApp can write data.'
      );
    }
    throw new Error(
      'Apps Script returned an unexpected response (not JSON). Please paste the updated Apps Script code and create a New Deployment.'
    );
  }

  if (json && json.ok === false) {
    throw new Error(`Apps Script error: ${json.error || 'Unknown error while writing to Google Sheet'}`);
  }

  return {
    sheetUrl: json?.sheetUrl ? normalizeGoogleSheetOpenUrl(json.sheetUrl) : undefined,
    rowCount: typeof json?.rows === 'number' ? json.rows : expectedRows,
  };
}

export async function postBillsToGoogleSheet(
  appsScriptUrl: string,
  bills: any[],
  sheetTitle = 'Collection Bills'
): Promise<{ sheetUrl?: string; rowCount: number }> {
  const rows = buildValuationSheetRows(bills);
  const payload = {
    action: 'sync_collection_bills',
    sheetName: sheetTitle,
    headers: VALUATION_SHEET_HEADERS,
    rows: rows.map((r) => [
      r.date,
      r.reservoir,
      r.collector,
      r.fieldOfficer,
      r.billNo,
      r.billReceived,
      r.qty250 > 0 ? Number(r.qty250.toFixed(3)) : '',
      r.rate250 > 0 ? Math.round(r.rate250) : '',
      r.val250 > 0 ? Math.round(r.val250) : 0,
      r.qty150 > 0 ? Number(r.qty150.toFixed(3)) : '',
      r.rate150 > 0 ? Math.round(r.rate150) : '',
      r.val150 > 0 ? Math.round(r.val150) : 0,
      r.qtyRej > 0 ? Number(r.qtyRej.toFixed(3)) : '',
      r.rateRej > 0 ? Math.round(r.rateRej) : '',
      r.valRej > 0 ? Math.round(r.valRej) : 0,
      r.qtyGalIsso > 0 ? Number(r.qtyGalIsso.toFixed(3)) : '',
      r.rateGalIsso > 0 ? Math.round(r.rateGalIsso) : '',
      r.valGalIsso > 0 ? Math.round(r.valGalIsso) : 0,
      r.otherQty > 0 ? Number(r.otherQty.toFixed(3)) : '',
      Number(r.totalQty.toFixed(3)),
      r.totalVal > 0 ? Math.round(r.totalVal) : 0,
    ]),
    syncedAt: new Date().toISOString(),
  };

  return sendPayloadToAppsScript(appsScriptUrl, payload, rows.length);
}

export async function triggerAutoSyncIfEnabled() {
  try {
    const config = await fetchSheetSyncConfig();
    if (!config.auto_sync_enabled || !config.apps_script_url?.trim()) {
      return;
    }

    const db = supabase as any;
    const { data: bills, error } = await db
      .from('association_bills')
      .select('*, employees(full_name, email), reservoirs(name)')
      .eq('status', 'approved')
      .order('bill_date', { ascending: true })
      .limit(5000);

    if (error || !bills || bills.length === 0) return;

    const result = await postBillsToGoogleSheet(config.apps_script_url, bills);
    const updatedAt = new Date().toISOString();
    const resolvedSheetUrl = result.sheetUrl || normalizeGoogleSheetOpenUrl(config.sheet_url);

    setCachedSheetSyncConfig({
      ...config,
      last_synced_at: updatedAt,
      last_synced_count: result.rowCount,
      sheet_url: resolvedSheetUrl,
    });

    await db
      .from('google_sheet_sync_configs')
      .upsert(
        {
          config_key: 'collection_bills',
          sheet_url: resolvedSheetUrl,
          apps_script_url: config.apps_script_url,
          auto_sync_enabled: config.auto_sync_enabled,
          last_synced_at: updatedAt,
          last_synced_count: result.rowCount,
        },
        { onConflict: 'config_key' }
      );
  } catch (err) {
    console.warn('Background Google Sheet auto-sync skipped:', err);
  }
}

/**
 * Extracts Google Spreadsheet ID from a full docs.google.com URL and returns
 * a direct CSV or XLSX export URL that Microsoft Excel (Data -> From Web) can link to live.
 */
export function buildExcelLiveLinkFromSheetUrl(
  sheetUrl: string,
  format: 'csv' | 'xlsx' = 'csv'
): string | null {
  if (!sheetUrl) return null;
  const match = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) return null;
  const sheetId = match[1];
  const gidMatch = sheetUrl.match(/gid=(\d+)/);
  const gidParam = gidMatch && format === 'csv' ? `&gid=${gidMatch[1]}` : '';
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=${format}${gidParam}`;
}

/**
 * Posts arbitrary tabular report rows (e.g., Daily Harvest & Cost) to the configured
 * Google Apps Script Web App so Excel / Google Sheets stays live-linked.
 */
export async function postCustomReportToGoogleSheet(
  appsScriptUrl: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>
): Promise<{ sheetUrl?: string; rowCount: number }> {
  const payload = {
    action: 'sync_daily_harvest_cost',
    sheetName,
    headers,
    rows,
    syncedAt: new Date().toISOString(),
  };

  return sendPayloadToAppsScript(appsScriptUrl, payload, rows.length);
}

/**
 * Unified Google Apps Script supporting BOTH:
 * 1) Collection Bills Valuation Sheet (21-column formatted sheet with formulas)
 * 2) Daily Harvest & Cost Report (dynamic grading columns)
 *
 * Also:
 * - Reuses the default empty first tab (gid=0) instead of leaving Sheet1 blank!
 * - Grants Editor access via DriveApp when authorized (fallback-safe)
 * - Returns English UI link (?hl=en&gid=...#gid=...)
 * - Supports GET health check (doGet) for 1-click connection testing
 */
export const GOOGLE_APPS_SCRIPT_TEMPLATE = `function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getActiveSheet();
  var sheetUrl = ss.getUrl() + '?hl=en&gid=' + sheet.getSheetId() + '#gid=' + sheet.getSheetId();
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, status: 'ready', sheetUrl: sheetUrl }))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrPrepareTargetSheet_(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    // Reuse the default first tab (gid=0) if it is completely empty so users never see a blank Sheet1
    var firstSheet = ss.getSheets()[0];
    if (firstSheet && firstSheet.getLastRow() === 0 && firstSheet.getLastColumn() === 0) {
      firstSheet.setName(sheetName);
      sheet = firstSheet;
    } else {
      sheet = ss.insertSheet(sheetName);
    }
  }
  return sheet;
}

function ensureEditorSharing_(ss) {
  try {
    var file = DriveApp.getFileById(ss.getId());
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.EDIT);
  } catch (e) {
    // If Drive scope wasn't enabled, owner can manually set Share -> Anyone with the link -> Editor
  }
}

function doPost(e) {
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = payload.action || 'sync_collection_bills';
    var defaultName = action === 'sync_daily_harvest_cost' ? 'Daily Harvest & Cost' : 'Collection Bills';
    var sheetName = payload.sheetName || defaultName;
    var sheet = getOrPrepareTargetSheet_(ss, sheetName);

    sheet.clear();

    var headers = payload.headers || [];
    var rows = payload.rows || [];
    var numCols = headers.length;

    if (action === 'sync_daily_harvest_cost' || numCols !== 21) {
      // Generic / Daily Harvest & Cost tabular layout
      if (numCols > 0) {
        sheet.getRange(1, 1, 1, numCols).setValues([headers])
          .setBackground('#1e3a5f')
          .setFontColor('#ffffff')
          .setFontWeight('bold')
          .setHorizontalAlignment('center')
          .setVerticalAlignment('middle')
          .setWrap(true);
        sheet.setRowHeight(1, 30);
      }

      if (rows.length > 0 && numCols > 0) {
        sheet.getRange(2, 1, rows.length, numCols).setValues(rows);
        // Highlight totals row if last row starts with TOTALS
        var lastRow = rows[rows.length - 1];
        if (lastRow && String(lastRow[0]).toUpperCase() === 'TOTALS') {
          sheet.getRange(rows.length + 1, 1, 1, numCols)
            .setBackground('#e2efda')
            .setFontWeight('bold');
        }
        sheet.getRange(1, 1, rows.length + 1, numCols).setBorder(true, true, true, true, true, true);
      }
    } else {
      // 21-column Collection Bills Valuation format
      sheet.getRange(1, 1, 1, numCols).setValues([headers])
        .setBackground('#a9d08e')
        .setFontColor('#000000')
        .setFontWeight('bold')
        .setHorizontalAlignment('center')
        .setVerticalAlignment('middle')
        .setWrap(true);
      sheet.setRowHeight(1, 32);

      // Highlight Reject and Gal Isso headers in red
      sheet.getRange(1, 13, 1, 6).setFontColor('#c00000');

      if (rows.length > 0) {
        sheet.getRange(2, 1, rows.length, numCols).setValues(rows);

        [7, 10, 13, 16, 19, 20].forEach(function(col) {
          sheet.getRange(2, col, rows.length, 1).setNumberFormat('0.000');
        });
        [8, 9, 11, 12, 14, 15, 17, 18, 21].forEach(function(col) {
          sheet.getRange(2, col, rows.length, 1).setNumberFormat('#,##0');
        });

        sheet.getRange(2, 8, rows.length, 1).setFontColor('#0000ff');
        sheet.getRange(2, 11, rows.length, 1).setFontColor('#0000ff');
        sheet.getRange(2, 14, rows.length, 1).setFontColor('#c00000');
        sheet.getRange(2, 17, rows.length, 1).setFontColor('#c00000');

        var totalRowIdx = rows.length + 2;
        var lastDataRow = rows.length + 1;
        sheet.getRange(totalRowIdx, 1).setValue('Total');
        sheet.getRange(totalRowIdx, 7).setFormula('=SUM(G2:G' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 8).setFormula('=IFERROR(I' + totalRowIdx + '/G' + totalRowIdx + ',0)');
        sheet.getRange(totalRowIdx, 9).setFormula('=SUM(I2:I' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 10).setFormula('=SUM(J2:J' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 11).setFormula('=IFERROR(L' + totalRowIdx + '/J' + totalRowIdx + ',0)');
        sheet.getRange(totalRowIdx, 12).setFormula('=SUM(L2:L' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 13).setFormula('=SUM(M2:M' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 14).setFormula('=IFERROR(O' + totalRowIdx + '/M' + totalRowIdx + ',0)');
        sheet.getRange(totalRowIdx, 15).setFormula('=SUM(O2:O' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 16).setFormula('=SUM(P2:P' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 17).setFormula('=IFERROR(R' + totalRowIdx + '/P' + totalRowIdx + ',0)');
        sheet.getRange(totalRowIdx, 18).setFormula('=SUM(R2:R' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 19).setFormula('=SUM(S2:S' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 20).setFormula('=SUM(T2:T' + lastDataRow + ')');
        sheet.getRange(totalRowIdx, 21).setFormula('=SUM(U2:U' + lastDataRow + ')');

        sheet.getRange(totalRowIdx, 1, 1, numCols)
          .setBackground('#e2efda')
          .setFontWeight('bold');
        [7, 10, 13, 16, 19, 20].forEach(function(col) {
          sheet.getRange(totalRowIdx, col).setNumberFormat('0.000');
        });
        [8, 9, 11, 12, 14, 15, 17, 18, 21].forEach(function(col) {
          sheet.getRange(totalRowIdx, col).setNumberFormat('#,##0.000');
        });

        sheet.getRange(1, 1, rows.length + 2, numCols).setBorder(true, true, true, true, true, true);
      }
    }

    sheet.setFrozenRows(1);
    if (numCols > 0) sheet.autoResizeColumns(1, numCols);
    ss.setActiveSheet(sheet);
    ensureEditorSharing_(ss);
    SpreadsheetApp.flush();

    var sheetUrl = ss.getUrl() + '?hl=en&gid=' + sheet.getSheetId() + '#gid=' + sheet.getSheetId();
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, sheetUrl: sheetUrl, rows: rows.length, sheetName: sheetName }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

export const DAILY_HARVEST_EXCEL_APPS_SCRIPT = GOOGLE_APPS_SCRIPT_TEMPLATE;
