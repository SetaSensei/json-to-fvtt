/**
 * Pure state manager for the DM Reconstruction Workbench.
 * Converts a ResolutionPlan into interactive UI rows, tracks DM overrides
 * (candidate swaps, manual search picks, include/skip/stub), and exports a
 * finalized ConfirmedPlan for Phase 3's ActorBuilder.
 */

const ACTION_EMBED = "embed";
const ACTION_STUB = "stub";
const ACTION_SKIP = "skip";

/**
 * Create an interactive row from a single resolved entry.
 * @param {string} id
 * @param {string} section
 * @param {object} entry
 * @param {object} [extra]
 */
function makeRow(id, section, entry, extra = {}) {
  const hasCandidate = Boolean(entry.selectedUuid && entry.candidates?.length > 0);

  // In Direct Reconstruction (which embeds items without firing interactive
  // AdvancementManager popups), covered features with a matched candidate MUST
  // be included by default so they actually appear on the character sheet.
  const action = hasCandidate ? ACTION_EMBED : ACTION_SKIP;

  return {
    id,
    section,
    inputName: entry.inputName,
    category: entry.category,
    raw: entry.raw,
    variants: entry.variants,
    status: entry.status,
    coveredBy: entry.coveredBy ?? null,
    selectedUuid: entry.selectedUuid ?? "",
    candidates: (entry.candidates ?? []).map((c) => ({ ...c })),
    action,
    included: action !== ACTION_SKIP,
    subtitle: extra.subtitle ?? "",
    level: extra.level ?? null,
    quantity: extra.quantity ?? null
  };
}

/**
 * Build mutable workbench state from a ResolutionPlan.
 * @param {object} plan
 * @returns {object}
 */
export function createWorkbenchState(plan) {
  const rows = [];
  let seq = 0;
  const nextId = (prefix) => `${prefix}-${++seq}`;

  if (plan.identity?.species) {
    rows.push(makeRow(nextId("id"), "identity", plan.identity.species, { subtitle: "Species" }));
  }
  if (plan.identity?.background) {
    rows.push(
      makeRow(nextId("id"), "identity", plan.identity.background, { subtitle: "Background" })
    );
  }

  for (const cls of plan.classes ?? []) {
    if (cls.classEntry) {
      rows.push(
        makeRow(nextId("cls"), "classes", cls.classEntry, {
          subtitle: `Level ${cls.level}${cls.hitDie ? ` (${cls.hitDie})` : ""}`,
          level: cls.level
        })
      );
    }
    if (cls.subclassEntry) {
      rows.push(
        makeRow(nextId("sub"), "classes", cls.subclassEntry, {
          subtitle: "Subclass"
        })
      );
    }
  }

  for (const feat of plan.features ?? []) {
    const src = feat.raw?.source ? `${feat.raw.source} (${feat.raw.category ?? "feature"})` : "";
    rows.push(makeRow(nextId("feat"), "features", feat, { subtitle: src }));
  }

  for (const ft of plan.feats ?? []) {
    const cat = ft.raw?.category ? `${ft.raw.category} feat` : "feat";
    rows.push(makeRow(nextId("ft"), "feats", ft, { subtitle: cat }));
  }

  for (const sp of plan.spells ?? []) {
    const lvl = typeof sp.raw?.level === "number" ? sp.raw.level : null;
    const lvlLabel = lvl === 0 ? "Cantrip" : lvl ? `Level ${lvl}` : "";
    rows.push(makeRow(nextId("sp"), "spells", sp, { subtitle: lvlLabel, level: lvl }));
  }

  for (const it of plan.items ?? []) {
    const qty = it.variants?.extractedQuantity ?? it.raw?.quantity ?? 1;
    rows.push(
      makeRow(nextId("it"), "items", it, {
        subtitle: qty > 1 ? `Qty ${qty}` : "",
        quantity: qty
      })
    );
  }

  return {
    plan,
    rows,
    showCovered: true,
    importMode: "merge" // "merge" | "replace"
  };
}

/**
 * Find a row by its unique ID.
 * @param {object} state
 * @param {string} rowId
 */
export function getRow(state, rowId) {
  return state.rows.find((r) => r.id === rowId) ?? null;
}

/**
 * Toggle inclusion of a row.
 * @param {object} state
 * @param {string} rowId
 * @param {boolean} included
 */
export function setRowIncluded(state, rowId, included) {
  const row = getRow(state, rowId);
  if (!row) return;
  row.included = Boolean(included);
  if (!row.included) {
    row.action = ACTION_SKIP;
  } else if (row.selectedUuid) {
    row.action = ACTION_EMBED;
  } else {
    row.action = ACTION_STUB;
  }
}

/**
 * Update a row's selected value from the candidate dropdown.
 * Special values: "__stub__" (create placeholder) or "__skip__" (skip).
 * @param {object} state
 * @param {string} rowId
 * @param {string} value
 */
export function setRowSelection(state, rowId, value) {
  const row = getRow(state, rowId);
  if (!row) return;

  if (!value || value === "__skip__") {
    row.selectedUuid = "";
    row.action = ACTION_SKIP;
    row.included = false;
  } else if (value === "__stub__") {
    row.selectedUuid = "";
    row.action = ACTION_STUB;
    row.included = true;
  } else {
    row.selectedUuid = value;
    row.action = ACTION_EMBED;
    row.included = true;
  }
}

/**
 * Inject a manually searched compendium entry into a row and select it.
 * @param {object} state
 * @param {string} rowId
 * @param {object} indexEntry - Entry from CompendiumIndex
 */
export function assignManualCandidate(state, rowId, indexEntry) {
  const row = getRow(state, rowId);
  if (!row || !indexEntry?.uuid) return;

  const exists = row.candidates.some((c) => c.uuid === indexEntry.uuid);
  if (!exists) {
    row.candidates.unshift({
      uuid: indexEntry.uuid,
      name: indexEntry.name,
      type: indexEntry.type,
      img: indexEntry.img ?? "",
      packId: indexEntry.packId,
      packLabel: indexEntry.packLabel,
      packPriority: indexEntry.packPriority ?? 0,
      rules: indexEntry.rules ?? "",
      level: indexEntry.level ?? null,
      tier: "manual",
      matchedVia: "manual-search",
      baseScore: 1,
      score: 1
    });
  }

  row.selectedUuid = indexEntry.uuid;
  row.action = ACTION_EMBED;
  row.included = true;
  if (row.status === "missing" || row.status === "ambiguous" || row.status === "fuzzy") {
    row.status = "matched";
  }
}

/**
 * Compute live counts for the workbench summary bar.
 * @param {object} state
 */
export function computeWorkbenchCounts(state) {
  const counts = {
    total: state.rows.length,
    matched: 0,
    ambiguous: 0,
    fuzzy: 0,
    covered: 0,
    missing: 0,
    toEmbed: 0,
    toStub: 0,
    toSkip: 0
  };

  for (const r of state.rows) {
    if (Object.hasOwn(counts, r.status)) counts[r.status]++;
    if (r.action === ACTION_EMBED) counts.toEmbed++;
    else if (r.action === ACTION_STUB) counts.toStub++;
    else counts.toSkip++;
  }

  return counts;
}

/**
 * Export the finalized ConfirmedPlan ready for Phase 3's ActorBuilder.
 * @param {object} state
 */
export function buildConfirmedPlan(state) {
  return {
    schemaVersion: state.plan.schemaVersion,
    importMode: state.importMode,
    character: state.plan.character,
    itemsToEmbed: state.rows
      .filter((r) => r.included && r.action === ACTION_EMBED && r.selectedUuid)
      .map((r) => ({
        rowId: r.id,
        section: r.section,
        category: r.category,
        inputName: r.inputName,
        uuid: r.selectedUuid,
        raw: r.raw,
        variants: r.variants,
        level: r.level,
        quantity: r.quantity
      })),
    stubsToCreate: state.rows
      .filter((r) => r.included && r.action === ACTION_STUB)
      .map((r) => ({
        rowId: r.id,
        section: r.section,
        category: r.category,
        inputName: r.inputName,
        raw: r.raw,
        level: r.level,
        quantity: r.quantity
      })),
    skipped: state.rows
      .filter((r) => !r.included || r.action === ACTION_SKIP)
      .map((r) => ({
        rowId: r.id,
        section: r.section,
        inputName: r.inputName,
        status: r.status
      }))
  };
}
