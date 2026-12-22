/**
 * Name normalization & search variant generation.
 * Evolved from vttes-to-foundry's `moduleLib.getNamesForSearch`.
 */

/**
 * Normalize a name for exact / index comparison:
 * - NFKD diacritic stripping
 * - curly quotes/apostrophes -> straight apostrophe
 * - en/em dashes -> hyphen
 * - collapse whitespace, trim, lowercase
 * @param {string} raw
 * @returns {string}
 */
export function normalizeName(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Strip punctuation to a pure alphanumeric/space form for loose comparisons.
 * @param {string} normalized
 * @returns {string}
 */
export function stripPunctuation(normalized) {
  return normalized
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Generate structured search variants for an input item/spell/feat name.
 *
 * Returns:
 * - `initialName`: original string
 * - `normalized`: base lowercase normalized string
 * - `exactVariants`: Tier 1 exact-equivalent variants (base + quantity-stripped)
 * - `structuralVariants`: Tier 3 structural variants (parenthetical, dash-subtype, bonus-stripped, comma-inverted)
 * - `hasFlavorName`: true if the original name carries custom flavor/parenthetical text worth preserving
 * - `extractedQuantity`: parsed trailing quantity if present (e.g., "Dagger (2)" -> 2), else null
 *
 * @param {string} rawName
 */
export function buildSearchVariants(rawName) {
  const initialName = String(rawName ?? "").trim();
  const normalized = normalizeName(initialName);

  const exactSet = new Set();
  const structuralSet = new Set();
  let hasFlavorName = false;
  let extractedQuantity = null;

  if (!normalized) {
    return {
      initialName,
      normalized: "",
      exactVariants: [],
      structuralVariants: [],
      hasFlavorName: false,
      extractedQuantity: null
    };
  }

  // Detect trailing quantity like "Dagger (2)" or "Torch x5"
  let base = normalized;
  const qtyParenMatch = base.match(/^(.+?)\s*\((\d+)\)$/);
  const qtyXMatch = base.match(/^(.+?)\s*[x×]\s*(\d+)$/i);
  if (qtyParenMatch) {
    extractedQuantity = Number.parseInt(qtyParenMatch[2], 10);
    base = qtyParenMatch[1].trim();
  } else if (qtyXMatch) {
    extractedQuantity = Number.parseInt(qtyXMatch[2], 10);
    base = qtyXMatch[1].trim();
  }

  exactSet.add(base);
  if (base !== normalized) {
    exactSet.add(normalized);
  }

  // 1. Parenthetical extraction: "Flame Tongue (Longsword)" -> "longsword" and "flame tongue"
  const parenMatch = base.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (parenMatch) {
    const outer = parenMatch[1].trim();
    const inner = parenMatch[2].trim();
    if (inner && !/^\d+$/.test(inner)) {
      structuralSet.add(inner);
      structuralSet.add(outer);
      hasFlavorName = true;
    }
  }

  // 2. Dash-subtype: "Magic Initiate - Cleric" -> "magic initiate (cleric)" & "magic initiate"
  const dashMatch = base.match(/^(.+?)\s+-\s+(.+)$/);
  if (dashMatch) {
    const head = dashMatch[1].trim();
    const tail = dashMatch[2].trim();
    structuralSet.add(`${head} (${tail})`);
    structuralSet.add(head);
    structuralSet.add(tail);
  }

  // 3. Colon-subtype: "Fighting Style: Defense" -> "fighting style (defense)" & "defense"
  const colonMatch = base.match(/^(.+?):\s*(.+)$/);
  if (colonMatch) {
    const head = colonMatch[1].trim();
    const tail = colonMatch[2].trim();
    structuralSet.add(`${head} (${tail})`);
    structuralSet.add(head);
    structuralSet.add(tail);
  }

  // 4. Magic bonus stripping: "+1 Longsword" / "Longsword +1" -> "longsword"
  const bonusStripped = base
    .replace(/^\+\d+\s+/, "")
    .replace(/\s+\+\d+$/, "")
    .trim();
  if (bonusStripped && bonusStripped !== base) {
    structuralSet.add(bonusStripped);
    hasFlavorName = true;
  }

  // 5. Two-word comma inversion: "Bullseye Lantern" -> "lantern, bullseye" (and vice versa)
  const commaMatch = base.match(/^([^,]+),\s*(.+)$/);
  if (commaMatch) {
    structuralSet.add(`${commaMatch[2].trim()} ${commaMatch[1].trim()}`);
  } else {
    const words = base.split(" ");
    if (words.length === 2) {
      structuralSet.add(`${words[1]}, ${words[0]}`);
    }
  }

  // 6. Punctuation-stripped fallback (e.g. "blindness/deafness" <-> "blindness deafness")
  const stripped = stripPunctuation(base);
  if (stripped && stripped !== base) {
    structuralSet.add(stripped);
  }

  // Remove any structural variant that is already in exactSet
  for (const ex of exactSet) {
    structuralSet.delete(ex);
  }

  return {
    initialName,
    normalized: base,
    exactVariants: [...exactSet],
    structuralVariants: [...structuralSet],
    hasFlavorName,
    extractedQuantity
  };
}
