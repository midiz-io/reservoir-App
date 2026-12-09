export const STANDARD_GRADING_OPTIONS = [
  '250 Up',
  '250 Below',
  'Grade B',
  'Gal Isso',
  'Live Freshwater Prawn',
] as const;

export const EXP_GRADING_OPTIONS = [
  '600g up EXP',
  '500g up EXP',
  '400g up EXP',
  '330g up EXP',
  '250g up EXP',
  '200g up EXP',
  '150g up EXP',
  '100g up EXP',
  '100g >',
] as const;

export const MASTER_GRADING_OPTIONS: string[] = [
  ...STANDARD_GRADING_OPTIONS,
  ...EXP_GRADING_OPTIONS,
];

/**
 * Checks whether a price_catalog description is a legacy verbose FWP duplicate
 * (e.g. "FWP 250g Below (1)", "FWP 250g Up (1)", "FWP Grade B (1)")
 * that should be hidden in favor of the clean standard names ("250 Up", "250 Below", "Grade B").
 */
export function isLegacyDuplicateGrading(description: string | null | undefined): boolean {
  const raw = (description || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();

  // Matches verbose "FWP 250g Below (1)", "FWP 250g Up (1)", "FWP Grade B (1)", etc.
  if (
    /^fwp\b/i.test(raw) &&
    (lower.includes('250') || lower.includes('grade b') || lower.includes('reject'))
  ) {
    return true;
  }

  return false;
}

/**
 * Maps legacy or differently-cased grading names to their canonical master name.
 */
export function normalizeGradingName(description: string | null | undefined): string {
  const raw = (description || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase().replace(/\s+/g, ' ');

  // Map verbose FWP duplicates to clean standard names
  if (/^fwp\b/i.test(raw)) {
    if (lower.includes('250') && lower.includes('up')) return '250 Up';
    if (lower.includes('250') && lower.includes('below')) return '250 Below';
    if (lower.includes('grade b') || lower.includes('reject')) return 'Grade B';
  }

  // Exact match against master list (case-insensitive)
  const masterMatch = MASTER_GRADING_OPTIONS.find(
    (opt) => opt.toLowerCase() === lower
  );
  if (masterMatch) return masterMatch;

  return raw;
}

/**
 * Builds a clean, deduplicated list of grading options for dropdowns:
 * - Removes legacy verbose "FWP 250g Below (1)" / "FWP 250g Up (1)" / "FWP Grade B (1)" duplicates
 * - Includes all standard gradings + all EXP gradings (600g up EXP .. 100g >)
 * - Keeps any other custom non-duplicate catalog items at the end
 */
export function buildCleanGradingOptions(
  catalogItems?: Array<{ item_description?: string | null }> | null
): string[] {
  const seenLower = new Set<string>();
  const result: string[] = [];

  const addIfNew = (label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    result.push(trimmed);
  };

  // 1. Always include master gradings first in clean logical order
  MASTER_GRADING_OPTIONS.forEach(addIfNew);

  // 2. Include any additional non-duplicate catalog items
  (catalogItems || []).forEach((ci) => {
    const desc = (ci.item_description || '').trim();
    if (!desc) return;
    if (isLegacyDuplicateGrading(desc)) return;
    const normalized = normalizeGradingName(desc);
    addIfNew(normalized);
  });

  return result;
}

/**
 * Finds the best matching price_catalog item for a selected grading,
 * transparently matching legacy FWP catalog records (e.g. "FWP 250g Up (1)" -> "250 Up")
 * so auto-pricing continues to work seamlessly even before catalog rows are renamed in DB.
 */
export function findCatalogPriceItem<
  T extends { item_description?: string | null; reservoir_id?: string | null; unit_price: number }
>(
  catalog: T[] | undefined,
  selectedDescription: string | null | undefined,
  reservoirId?: string | null
): T | null {
  if (!catalog || !selectedDescription) return null;
  const targetNorm = normalizeGradingName(selectedDescription).toLowerCase();
  if (!targetNorm) return null;

  const matchingItems = catalog.filter((ci) => {
    const ciNorm = normalizeGradingName(ci.item_description).toLowerCase();
    const ciRaw = (ci.item_description || '').trim().toLowerCase();
    const nameMatches = ciNorm === targetNorm || ciRaw === targetNorm;
    const reservoirMatches = !ci.reservoir_id || ci.reservoir_id === reservoirId;
    return nameMatches && reservoirMatches;
  });

  if (matchingItems.length === 0) return null;

  // Prefer reservoir-specific exact match > reservoir-specific normalized match > general exact > general normalized
  const exactRes = matchingItems.find(
    (ci) =>
      ci.reservoir_id === reservoirId &&
      (ci.item_description || '').trim().toLowerCase() === targetNorm
  );
  if (exactRes) return exactRes;

  const normRes = matchingItems.find((ci) => ci.reservoir_id === reservoirId);
  if (normRes) return normRes;

  const exactGen = matchingItems.find(
    (ci) =>
      !ci.reservoir_id &&
      (ci.item_description || '').trim().toLowerCase() === targetNorm
  );
  if (exactGen) return exactGen;

  return matchingItems[0];
}
