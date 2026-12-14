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
 * Strips a trailing unit suffix in parentheses (e.g. "250 Up (kg)", "250 Up (1)", "600g up EXP (1kg)")
 * that PricesItemsPage appends when a unit is filled in.
 */
function stripTrailingUnitParen(text: string): string {
  return text.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

/**
 * Maps legacy, unit-suffixed, or differently-cased grading names to their canonical master name.
 */
export function normalizeGradingName(description: string | null | undefined): string {
  const raw = (description || '').trim();
  if (!raw) return '';

  const stripped = stripTrailingUnitParen(raw) || raw;
  const lower = stripped.toLowerCase().replace(/\s+/g, ' ').trim();
  const compact = lower.replace(/\s+/g, '');

  // 1. Exact match against master list (case-insensitive, after stripping trailing unit parens)
  const masterMatch = MASTER_GRADING_OPTIONS.find(
    (opt) => opt.toLowerCase() === lower
  );
  if (masterMatch) return masterMatch;

  // 2. EXP gradings (handle spacing/casing variants like "250 g up exp", "100g>", "100 g >")
  if (lower.includes('exp')) {
    const numMatch = lower.match(/\b(600|500|400|330|250|200|150|100)\s*g?\b/);
    if (numMatch) {
      return `${numMatch[1]}g up EXP`;
    }
  }
  if (compact === '100g>' || compact === '100>' || lower === '100g >' || lower === '100 g >') {
    return '100g >';
  }

  // 3. Map verbose FWP duplicates and common shorthand variants to clean standard names
  if (
    /^fwp\b/i.test(stripped) ||
    /^250\s*g?\s*(up|\+|above)$/i.test(lower) ||
    compact === '250up' ||
    compact === '250gup'
  ) {
    if (lower.includes('250') && (lower.includes('up') || lower.includes('above') || lower.includes('+'))) {
      return '250 Up';
    }
    if (lower.includes('250') && (lower.includes('below') || lower.includes('under') || lower.includes('down'))) {
      return '250 Below';
    }
    if (lower.includes('grade b') || lower.includes('b grade') || lower.includes('reject')) {
      return 'Grade B';
    }
  }

  if (
    /^250\s*g?\s*(below|under|down)$/i.test(lower) ||
    /^(below|under)\s*250\s*g?$/i.test(lower) ||
    compact === '250below' ||
    compact === '250gbelow'
  ) {
    return '250 Below';
  }

  if (
    lower === 'grade b' ||
    lower === 'grade-b' ||
    lower === 'b grade' ||
    lower === 'reject' ||
    lower === 'grade b / reject'
  ) {
    return 'Grade B';
  }

  if (lower === 'gal isso' || lower === 'gal-isso' || compact === 'galisso') {
    return 'Gal Isso';
  }

  if (
    lower === 'live freshwater prawn' ||
    lower === 'live fw prawn' ||
    lower === 'live fwp'
  ) {
    return 'Live Freshwater Prawn';
  }

  return stripped;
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
 * strictly prioritizing reservoir-specific prices before falling back to general prices,
 * and transparently matching unit-suffixed ("250 Up (kg)") or legacy ("FWP 250g Up (1)") records.
 */
export function findCatalogPriceItem<
  T extends { item_description?: string | null; reservoir_id?: string | null; unit_price: number }
>(
  catalog: T[] | undefined,
  selectedDescription: string | null | undefined,
  reservoirId?: string | null
): T | null {
  if (!catalog || !selectedDescription) return null;
  const targetRaw = selectedDescription.trim().toLowerCase();
  const targetNorm = normalizeGradingName(selectedDescription).toLowerCase();
  if (!targetNorm) return null;

  const isNameMatch = (ci: T) => {
    const ciRaw = (ci.item_description || '').trim().toLowerCase();
    const ciStripped = stripTrailingUnitParen(ci.item_description || '').toLowerCase();
    const ciNorm = normalizeGradingName(ci.item_description).toLowerCase();
    return (
      ciNorm === targetNorm ||
      ciRaw === targetNorm ||
      ciRaw === targetRaw ||
      ciStripped === targetNorm ||
      ciStripped === targetRaw
    );
  };

  // 1. Strictly check reservoir-specific catalog entries FIRST when a reservoir is selected
  if (reservoirId) {
    const reservoirMatches = catalog.filter(
      (ci) => ci.reservoir_id === reservoirId && isNameMatch(ci)
    );
    if (reservoirMatches.length > 0) {
      const exactRes = reservoirMatches.find(
        (ci) =>
          (ci.item_description || '').trim().toLowerCase() === targetNorm ||
          stripTrailingUnitParen(ci.item_description || '').toLowerCase() === targetNorm
      );
      return exactRes || reservoirMatches[0];
    }
  }

  // 2. Fall back to General (All Reservoirs) catalog entries
  const generalMatches = catalog.filter(
    (ci) => !ci.reservoir_id && isNameMatch(ci)
  );
  if (generalMatches.length > 0) {
    const exactGen = generalMatches.find(
      (ci) =>
        (ci.item_description || '').trim().toLowerCase() === targetNorm ||
        stripTrailingUnitParen(ci.item_description || '').toLowerCase() === targetNorm
    );
    return exactGen || generalMatches[0];
  }

  return null;
}
