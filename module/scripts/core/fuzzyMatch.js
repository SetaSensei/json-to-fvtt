import { normalizeName, stripPunctuation } from "./nameNormalizer.js";

/**
 * Compute Levenshtein edit distance between two strings.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/**
 * Normalized Levenshtein similarity in [0, 1].
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function levenshteinSimilarity(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  return 1 - levenshteinDistance(a, b) / maxLen;
}

/**
 * Token overlap score combining Jaccard similarity and subset containment.
 * Useful when an input name is a subset of the Foundry name (e.g.,
 * "Hideous Laughter" vs "Tasha's Hideous Laughter", or "High Elf Lineage" vs "Elven Lineage").
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function tokenSimilarity(a, b) {
  const tokensA = new Set(stripPunctuation(a).split(" ").filter(Boolean));
  const tokensB = new Set(stripPunctuation(b).split(" ").filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  if (intersection === 0) return 0;

  const union = tokensA.size + tokensB.size - intersection;
  const jaccard = intersection / union;
  const containment = intersection / Math.min(tokensA.size, tokensB.size);

  // Blend Jaccard with containment so exact sub-phrases score well without
  // letting single-word coincidences dominate.
  const minTokens = Math.min(tokensA.size, tokensB.size);
  const containmentWeight = minTokens >= 2 ? 0.55 : 0.2;
  return jaccard * (1 - containmentWeight) + containment * containmentWeight;
}

/**
 * Combined fuzzy similarity score in [0, 1].
 * @param {string} queryRaw
 * @param {string} candidateRaw
 * @returns {number}
 */
export function fuzzySimilarity(queryRaw, candidateRaw) {
  const a = stripPunctuation(normalizeName(queryRaw));
  const b = stripPunctuation(normalizeName(candidateRaw));
  if (!a || !b) return 0;
  if (a === b) return 1;

  const lev = levenshteinSimilarity(a, b);
  const tok = tokenSimilarity(a, b);
  return Math.max(lev, tok * 0.92, lev * 0.5 + tok * 0.5);
}
