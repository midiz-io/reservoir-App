import { TagDispatch } from '@/hooks/useTagDispatches';

export const MAX_EXPANDED_TAGS_PER_DISPATCH = 5000;

export interface BillTagReference {
  billId: string;
  billNo: string;
  billDate: string;
  receivedDate: string;
  status: string;
  reservoirId: string;
  reservoirName: string;
  supplierName: string;
  boxNumber: string | null;
}

export interface DispatchedTagEntry {
  tagCode: string;
  normalizedCode: string;
  numericValue: number;
  dispatchId: string;
  sentDate: string;
  receivedDate: string | null;
  prefix: string;
  reservoirId: string | null;
  reservoirName: string | null;
  locationId: string | null;
  locationName: string | null;
  officerId: string | null;
  officerName: string | null;
  arrived: boolean;
  matchedBills: BillTagReference[];
}

export function formatTagNumber(prefix: string, num: number, padLength: number): string {
  const safePrefix = prefix || '';
  const numStr = padLength > 0 ? String(num).padStart(padLength, '0') : String(num);
  return `${safePrefix}${numStr}`;
}

export function normalizeTagCode(tag: string): string {
  return tag.trim().toUpperCase();
}

/**
 * Strips leading zeros from a purely numeric tag string (e.g., "0224601" -> "224601").
 */
export function toNumericCanonicalTag(tag: string): string | null {
  const clean = tag.trim();
  if (!/^\d+$/.test(clean)) return null;
  return String(parseInt(clean, 10));
}

/**
 * Expands a single shorthand/range segment such as:
 * - "224601"
 * - "224601-224605"
 * - "021241/42-43/44-45/46-47"
 * - "020230/29"
 * - "020150/49-48/47-46/45"
 * - "TAG-001 to TAG-005"
 */
function expandTagExpression(expr: string): string[] {
  const trimmed = expr.trim();
  if (!trimmed) return [];

  // Replace " to " with "-" for range handling
  const normalized = trimmed.replace(/\s+to\s+/gi, '-');

  // Split by "/" or "-" while keeping track of the base prefix/digits
  // Case 1: Full range with two full tags separated by "-" (no slashes), e.g., "224601-224605" or "TAG-001-TAG-005"
  if (!normalized.includes('/')) {
    const simpleRange = normalized.match(/^([A-Za-z_-]*?)(\d+)\s*-\s*([A-Za-z_-]*?)(\d+)$/);
    if (simpleRange) {
      const [, p1, n1Str, p2, n2Str] = simpleRange;
      if (p1.toUpperCase() === p2.toUpperCase() && (!p1 || p2.length > 0)) {
        const startNum = parseInt(n1Str, 10);
        const endNum = parseInt(n2Str, 10);
        // Handle full numbers (e.g. 224601-224605) OR shorthand suffix (e.g. 224601-05)
        if (n2Str.length < n1Str.length && !p2) {
          const basePrefix = n1Str.slice(0, n1Str.length - n2Str.length);
          const fullEnd = parseInt(`${basePrefix}${n2Str}`, 10);
          const diff = Math.abs(fullEnd - startNum);
          if (diff <= 500) {
            const step = fullEnd >= startNum ? 1 : -1;
            const padLen = n1Str.startsWith('0') ? n1Str.length : 0;
            const out: string[] = [];
            for (let cur = startNum; step > 0 ? cur <= fullEnd : cur >= fullEnd; cur += step) {
              out.push(formatTagNumber(p1, cur, padLen));
            }
            return out;
          }
        } else if (Math.abs(endNum - startNum) <= 500) {
          const step = endNum >= startNum ? 1 : -1;
          const padLen = n1Str.startsWith('0') ? n1Str.length : 0;
          const out: string[] = [];
          for (let cur = startNum; step > 0 ? cur <= endNum : cur >= endNum; cur += step) {
            out.push(formatTagNumber(p1, cur, padLen));
          }
          return out;
        }
      }
    }
    return [trimmed];
  }

  // Case 2: Slash-delimited shorthand like "021241/42-43/44-45" or "020150/49-48/47-46/45" or "224601/02/03"
  const parts = normalized.split(/[/-]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return [];

  const firstMatch = parts[0].match(/^([A-Za-z_-]*?)(\d+)$/);
  if (!firstMatch) return parts;

  const baseAlphaPrefix = firstMatch[1];
  let currentFullDigits = firstMatch[2];
  const padLen = currentFullDigits.startsWith('0') ? currentFullDigits.length : 0;

  const expanded: string[] = [`${baseAlphaPrefix}${currentFullDigits}`];

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (/^\d+$/.test(part)) {
      if (part.length < currentFullDigits.length) {
        // Shorthand suffix: replace trailing digits of previous tag
        const candidateDigits =
          currentFullDigits.slice(0, currentFullDigits.length - part.length) + part;
        const prevNum = parseInt(currentFullDigits, 10);
        let nextNum = parseInt(candidateDigits, 10);
        // Handle rollover (e.g. 021299/00 -> 021300) if difference is large negative
        const mod = Math.pow(10, part.length);
        if (prevNum - nextNum > mod / 2) {
          nextNum += mod;
        }
        currentFullDigits = padLen > 0 ? String(nextNum).padStart(padLen, '0') : String(nextNum);
        expanded.push(`${baseAlphaPrefix}${currentFullDigits}`);
      } else {
        currentFullDigits = part;
        expanded.push(`${baseAlphaPrefix}${currentFullDigits}`);
      }
    } else {
      expanded.push(part);
    }
  }

  return expanded;
}

/**
 * Parses sealing_tag_number strings from bills into individual normalized tag tokens.
 * Supports:
 * - Single tags: "224601"
 * - Comma / semicolon / newline separated: "224601, 224602"
 * - Ranges: "224601-224605" or "224601 to 224605"
 * - Shorthand slash/dash lists: "021241/42-43/44-45", "020230/29"
 */
export function parseBillTags(sealingTagNumber: string | null | undefined): string[] {
  if (!sealingTagNumber) return [];

  const chunks = sealingTagNumber
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const result: string[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    // Also split space-separated independent tags (but preserve "1001 to 1005")
    const subChunks = /\s+to\s+/i.test(chunk) ? [chunk] : chunk.split(/\s+/).filter(Boolean);
    for (const sub of subChunks) {
      const expanded = expandTagExpression(sub);
      for (const tag of expanded) {
        const clean = tag.trim();
        if (!clean || clean === '.' || clean === '..' || clean === '-') continue;
        const key = clean.toUpperCase();
        if (!seen.has(key)) {
          seen.add(key);
          result.push(clean);
        }
      }
    }
  }

  return result;
}

/**
 * Parses a start & end tag string (e.g. "TAG-0010" & "TAG-0050" or "1001" & "1050")
 * into prefix, start_number, end_number, and pad_length.
 */
export function parseTagRangeStrings(
  startInput: string,
  endInput: string,
  explicitPrefix?: string
): {
  prefix: string;
  startNumber: number;
  endNumber: number;
  padLength: number;
  error?: string;
} {
  const s = startInput.trim();
  const e = endInput.trim();

  if (!s || !e) {
    return { prefix: '', startNumber: 0, endNumber: 0, padLength: 0, error: 'Start and End tag numbers are required.' };
  }

  const startMatch = s.match(/^(.*?)(\d+)$/);
  const endMatch = e.match(/^(.*?)(\d+)$/);

  if (!startMatch || !endMatch) {
    return { prefix: '', startNumber: 0, endNumber: 0, padLength: 0, error: 'Tag range must end with numbers (e.g. 1001 or TAG-1001).' };
  }

  const startPrefix = startMatch[1];
  const endPrefix = endMatch[1];

  if (startPrefix.toUpperCase() !== endPrefix.toUpperCase()) {
    return {
      prefix: '',
      startNumber: 0,
      endNumber: 0,
      padLength: 0,
      error: `Start prefix "${startPrefix}" does not match end prefix "${endPrefix}".`,
    };
  }

  const startNumStr = startMatch[2];
  const endNumStr = endMatch[2];
  const startNumber = parseInt(startNumStr, 10);
  const endNumber = parseInt(endNumStr, 10);

  if (endNumber < startNumber) {
    return {
      prefix: '',
      startNumber: 0,
      endNumber: 0,
      padLength: 0,
      error: 'End tag number must be greater than or equal to Start tag number.',
    };
  }

  if (endNumber - startNumber + 1 > MAX_EXPANDED_TAGS_PER_DISPATCH) {
    return {
      prefix: '',
      startNumber: 0,
      endNumber: 0,
      padLength: 0,
      error: `Single dispatch range cannot exceed ${MAX_EXPANDED_TAGS_PER_DISPATCH} tags.`,
    };
  }

  const prefix = explicitPrefix !== undefined && explicitPrefix.trim() !== '' ? explicitPrefix.trim() : startPrefix;
  const padLength = startNumStr.startsWith('0') && startNumStr.length > 1 ? startNumStr.length : 0;

  return { prefix, startNumber, endNumber, padLength };
}

function extractBillReceivedDate(bill: any): string {
  const raw = bill.bill_date || bill.created_at || '';
  return raw ? String(raw).split('T')[0] : '';
}

/**
 * Generates an index of all tags recorded on bills (excluding rejected bills).
 * Indexes both exact normalized tag codes and leading-zero-stripped numeric values.
 */
export function buildBillTagIndex(bills: any[] | undefined): Map<string, BillTagReference[]> {
  const index = new Map<string, BillTagReference[]>();
  if (!bills) return index;

  const addRef = (key: string, ref: BillTagReference) => {
    const existing = index.get(key) || [];
    if (!existing.some((r) => r.billId === ref.billId)) {
      existing.push(ref);
      index.set(key, existing);
    }
  };

  for (const bill of bills) {
    if (bill.status === 'rejected') continue;
    const tags = parseBillTags(bill.sealing_tag_number);
    const receivedDate = extractBillReceivedDate(bill);

    for (const rawTag of tags) {
      const norm = normalizeTagCode(rawTag);
      const ref: BillTagReference = {
        billId: bill.id,
        billNo: bill.bill_no,
        billDate: receivedDate,
        receivedDate,
        status: bill.status || 'pending',
        reservoirId: bill.reservoir_id,
        reservoirName: bill.reservoirs?.name || '—',
        supplierName: bill.supplier_name || '—',
        boxNumber: bill.box_number || null,
      };
      addRef(norm, ref);

      // Also index numeric canonical form (handles leading zeros like 0224601 <-> 224601)
      const numericKey = toNumericCanonicalTag(norm);
      if (numericKey && numericKey !== norm) {
        addRef(`NUM:${numericKey}`, ref);
      } else if (numericKey) {
        addRef(`NUM:${numericKey}`, ref);
      }
    }
  }
  return index;
}

/**
 * Expands dispatches into individual tag entries and cross-references against bills.
 */
export function buildDispatchedTagsList(
  dispatches: TagDispatch[] | undefined,
  bills: any[] | undefined
): DispatchedTagEntry[] {
  if (!dispatches || dispatches.length === 0) return [];
  const billIndex = buildBillTagIndex(bills);
  const result: DispatchedTagEntry[] = [];

  for (const d of dispatches) {
    const count = Math.min(
      Math.max(0, d.end_number - d.start_number + 1),
      MAX_EXPANDED_TAGS_PER_DISPATCH
    );
    for (let i = 0; i < count; i++) {
      const num = d.start_number + i;
      const tagCode = formatTagNumber(d.prefix || '', num, d.pad_length || 0);
      const normalizedCode = normalizeTagCode(tagCode);

      // Check exact match first, then numeric canonical match (handles leading zeros)
      let matchedBills = billIndex.get(normalizedCode) || [];
      if (matchedBills.length === 0 && !d.prefix) {
        matchedBills = billIndex.get(`NUM:${num}`) || [];
      }

      // Compute earliest received date from matched bills
      let receivedDate: string | null = null;
      if (matchedBills.length > 0) {
        const dates = matchedBills
          .map((b) => b.receivedDate)
          .filter(Boolean)
          .sort();
        receivedDate = dates[0] || null;
      }

      result.push({
        tagCode,
        normalizedCode,
        numericValue: num,
        dispatchId: d.id,
        sentDate: d.sent_date,
        receivedDate,
        prefix: d.prefix || '',
        reservoirId: d.reservoir_id,
        reservoirName: d.reservoirs?.name || null,
        locationId: d.location_id,
        locationName: d.locations?.name || null,
        officerId: d.field_officer_employee_id,
        officerName: d.employees?.full_name || null,
        arrived: matchedBills.length > 0,
        matchedBills,
      });
    }
  }

  return result;
}

/**
 * Matches a user-typed single tag string against dispatched tags.
 * Supports exact match (case-insensitive) and numeric match when unambiguous.
 */
export function findMatchingDispatchedTag(
  rawInput: string,
  dispatchedTags: DispatchedTagEntry[]
): DispatchedTagEntry | null {
  const norm = normalizeTagCode(rawInput);
  if (!norm) return null;

  const exact = dispatchedTags.find((t) => t.normalizedCode === norm);
  if (exact) return exact;

  // Fallback: if input is purely numeric, check if a dispatched tag with no prefix matches its integer value
  if (/^\d+$/.test(norm)) {
    const inputNum = parseInt(norm, 10);
    const numMatch = dispatchedTags.find(
      (t) => !t.prefix && t.numericValue === inputNum
    );
    if (numMatch) return numMatch;
  }

  return null;
}
