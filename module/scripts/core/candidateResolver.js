import { getAliasesFor } from "../data/aliases.js";
import { buildSearchVariants, normalizeName, stripPunctuation } from "./nameNormalizer.js";
import { fuzzySimilarity } from "./fuzzyMatch.js";

export const CATEGORY_ITEM_TYPES = {
  species: ["race"],
  background: ["background"],
  class: ["class"],
  subclass: ["subclass"],
  feat: ["feat"],
  spell: ["spell"],
  item: ["weapon", "equipment", "consumable", "tool", "container", "loot"]
};

const TIER_BASE_SCORE = {
  exact: 1.0,
  alias: 0.95,
  structural: 0.86
};

const DEFAULT_OPTIONS = {
  rulesPreference: "2024",
  maxCandidates: 5,
  fuzzyThreshold: 0.7,
  ambiguousDelta: 0.06,
  getDocument: null
};

/**
 * Compute final candidate score incorporating rules edition & contextual hints.
 * @param {number} baseScore
 * @param {object} entry
 * @param {object} context
 * @param {object} options
 * @returns {number}
 */
function scoreCandidate(baseScore, entry, context, options) {
  let score = baseScore;

  // Rules version preference bonus
  if (options.rulesPreference && options.rulesPreference !== "any") {
    if (entry.rules === options.rulesPreference) {
      score += 0.1;
    } else if (entry.rules && entry.rules !== options.rulesPreference) {
      score -= 0.04;
    }
  }

  // Spell level consistency bonus/penalty
  if (context.category === "spell" && typeof context.level === "number" && typeof entry.level === "number") {
    if (context.level === entry.level) {
      score += 0.1;
    } else {
      score -= 0.25;
    }
  }

  return Math.round(score * 1000) / 1000;
}

/**
 * Resolve a single entry against the CompendiumIndex using the 4-tier cascade.
 *
 * @param {object} input
 * @param {string} input.name
 * @param {string} input.category - species | background | class | subclass | feat | spell | item
 * @param {number} [input.level] - Spell level hint
 * @param {object} [input.raw] - Original JSON item object
 * @param {import("./compendiumIndexer.js").CompendiumIndex} index
 * @param {object} [userOptions]
 */
export function resolveSingleEntry(input, index, userOptions = {}) {
  const options = { ...DEFAULT_OPTIONS, ...userOptions };
  const allowedTypes = CATEGORY_ITEM_TYPES[input.category] ?? ["feat"];
  const variants = buildSearchVariants(input.name);

  if (!variants.normalized) {
    return {
      inputName: input.name ?? "",
      category: input.category,
      raw: input.raw ?? input,
      variants,
      status: "missing",
      selectedUuid: null,
      candidates: [],
      coveredBy: null
    };
  }

  /** @type {Map<string, { entry: object, tier: string, baseScore: number, matchedVia: string }>} */
  const candidateMap = new Map();

  const recordHit = (entry, tier, baseScore, matchedVia) => {
    const existing = candidateMap.get(entry.uuid);
    if (!existing || baseScore > existing.baseScore) {
      candidateMap.set(entry.uuid, { entry, tier, baseScore, matchedVia });
    }
  };

  // Tier 1: Exact Normalized
  for (const exact of variants.exactVariants) {
    for (const hit of index.findByNormalizedName(exact, allowedTypes)) {
      recordHit(hit, "exact", TIER_BASE_SCORE.exact, exact);
    }
  }

  // Tier 2: Alias / Correspondance table
  const aliases = getAliasesFor(input.category, variants.normalized);
  for (const alias of aliases) {
    const normAlias = normalizeName(alias);
    for (const hit of index.findByNormalizedName(normAlias, allowedTypes)) {
      recordHit(hit, "alias", TIER_BASE_SCORE.alias, alias);
    }
  }

  // Tier 3: Structural variants (parentheticals, dash-subtypes, bonus-stripped, comma-inverted)
  for (const variant of variants.structuralVariants) {
    for (const hit of index.findByNormalizedName(variant, allowedTypes)) {
      recordHit(hit, "structural", TIER_BASE_SCORE.structural, variant);
    }
    const stripped = stripPunctuation(variant);
    if (stripped) {
      for (const hit of index.findByStrippedName(stripped, allowedTypes)) {
        recordHit(hit, "structural", TIER_BASE_SCORE.structural - 0.02, variant);
      }
    }
  }

  // Tier 4: Fuzzy similarity (run when no exact/alias hit exists, or to supplement weak hits)
  const hasHighConfidence = [...candidateMap.values()].some(
    (c) => c.tier === "exact" || c.tier === "alias"
  );
  if (!hasHighConfidence) {
    const pool = index.getAllOfTypes(allowedTypes);
    for (const entry of pool) {
      if (candidateMap.has(entry.uuid)) continue;
      const sim = fuzzySimilarity(variants.normalized, entry.normalizedName);
      if (sim >= options.fuzzyThreshold) {
        // Scale fuzzy similarity into [0.70, 0.84] so it never outranks exact/alias/structural
        const scaled = Math.min(0.84, sim * 0.85);
        recordHit(entry, "fuzzy", scaled, `fuzzy(${sim.toFixed(2)})`);
      }
    }
  }

  // Score, rank, and cap candidates
  const ranked = [...candidateMap.values()]
    .map((c) => ({
      uuid: c.entry.uuid,
      name: c.entry.name,
      type: c.entry.type,
      img: c.entry.img,
      packId: c.entry.packId,
      packLabel: c.entry.packLabel,
      packPriority: c.entry.packPriority,
      rules: c.entry.rules,
      level: c.entry.level,
      tier: c.tier,
      matchedVia: c.matchedVia,
      baseScore: c.baseScore,
      score: scoreCandidate(c.baseScore, c.entry, input, options)
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.packPriority !== b.packPriority) return a.packPriority - b.packPriority;
      return a.name.localeCompare(b.name);
    })
    .slice(0, options.maxCandidates);

  // Classify resolution status
  let status = "missing";
  let selectedUuid = null;

  if (ranked.length > 0) {
    const top = ranked[0];
    const second = ranked[1];
    selectedUuid = top.uuid;

    if (top.tier === "exact" || top.tier === "alias") {
      const isCloseTie =
        second &&
        top.score - second.score <= options.ambiguousDelta &&
        second.packPriority === top.packPriority;
      status = isCloseTie ? "ambiguous" : "matched";
    } else {
      const isCloseTie = second && top.score - second.score <= options.ambiguousDelta;
      status = isCloseTie ? "ambiguous" : "fuzzy";
    }
  }

  return {
    inputName: input.name,
    category: input.category,
    raw: input.raw ?? input,
    variants,
    status,
    selectedUuid,
    candidates: ranked,
    coveredBy: null
  };
}

/**
 * Inspect `system.advancement` ItemGrant entries on resolved Core Identity items
 * (Species, Background, Classes) to collect names of already-granted features/feats.
 *
 * @param {Array<{ label: string, resolution: object | null }>} coreItems
 * @param {import("./compendiumIndexer.js").CompendiumIndex} index
 * @param {((uuid: string) => Promise<object | null>) | null} getDocument
 * @returns {Promise<Map<string, { sourceLabel: string, sourceUuid: string }>>}
 */
async function collectGrantedFeatureNames(coreItems, index, getDocument) {
  const granted = new Map();
  if (typeof getDocument !== "function") return granted;

  for (const { label, resolution } of coreItems) {
    if (!resolution?.selectedUuid) continue;
    let doc = null;
    try {
      doc = await getDocument(resolution.selectedUuid);
    } catch {
      continue;
    }
    // In Foundry dnd5e v4+/v6+, system.advancement is an iterable Collection, not a plain Array.
    const advancements = doc?.system?.advancement;
    if (!advancements || typeof advancements[Symbol.iterator] !== "function") continue;

    for (const adv of advancements) {
      if (adv?.type !== "ItemGrant") continue;
      const grantedItems = adv.configuration?.items ?? [];
      for (const itemRef of grantedItems) {
        const uuid = typeof itemRef === "string" ? itemRef : itemRef?.uuid;
        if (!uuid) continue;
        const indexed = index.getByUuid(uuid);
        if (indexed?.normalizedName) {
          granted.set(indexed.normalizedName, {
            sourceLabel: label,
            sourceUuid: resolution.selectedUuid
          });
        }
      }
    }
  }

  return granted;
}

/**
 * Resolve an entire validated character JSON payload against a CompendiumIndex.
 *
 * @param {object} characterJson - Validated JSON from `validateCharacterJson().data`
 * @param {import("./compendiumIndexer.js").CompendiumIndex} index
 * @param {object} [userOptions]
 * @returns {Promise<object>} ResolutionPlan
 */
export async function resolveCharacter(characterJson, index, userOptions = {}) {
  const defaultGetDoc = typeof globalThis.fromUuid === "function" ? globalThis.fromUuid : null;
  const options = { ...DEFAULT_OPTIONS, getDocument: defaultGetDoc, ...userOptions };

  // 1. Core Identity: Species & Background
  const species = characterJson.meta.species
    ? resolveSingleEntry(
        { name: characterJson.meta.species, category: "species", raw: characterJson.meta.species },
        index,
        options
      )
    : null;

  const background = characterJson.meta.background
    ? resolveSingleEntry(
        {
          name: characterJson.meta.background,
          category: "background",
          raw: characterJson.meta.background
        },
        index,
        options
      )
    : null;

  // 2. Classes & Subclasses
  const classes = (characterJson.classes ?? []).map((cls) => ({
    level: cls.level ?? 1,
    hitDie: cls.hitDie ?? "",
    classEntry: resolveSingleEntry({ name: cls.name, category: "class", raw: cls }, index, options),
    subclassEntry: cls.subclass
      ? resolveSingleEntry({ name: cls.subclass, category: "subclass", raw: cls }, index, options)
      : null
  }));

  // 3. Advancement pre-check: find features/feats already granted by Species/Background/Class
  const coreRefs = [
    { label: species?.candidates[0]?.name ?? characterJson.meta.species, resolution: species },
    {
      label: background?.candidates[0]?.name ?? characterJson.meta.background,
      resolution: background
    },
    ...classes.map((c) => ({
      label: c.classEntry?.candidates[0]?.name ?? c.classEntry?.inputName,
      resolution: c.classEntry
    }))
  ];
  const grantedByAdvancement = await collectGrantedFeatureNames(
    coreRefs,
    index,
    options.getDocument
  );

  const applyCoverage = (entry) => {
    const namesToCheck = [
      entry.variants.normalized,
      ...entry.variants.structuralVariants,
      ...(entry.candidates[0] ? [normalizeName(entry.candidates[0].name)] : [])
    ];
    for (const n of namesToCheck) {
      const hit = grantedByAdvancement.get(n);
      if (hit) {
        entry.status = "covered";
        entry.coveredBy = hit;
        break;
      }
    }
    return entry;
  };

  // 4. Features & Feats
  const features = (characterJson.features ?? []).map((f) =>
    applyCoverage(resolveSingleEntry({ name: f.name, category: "feat", raw: f }, index, options))
  );

  const feats = (characterJson.feats ?? []).map((ft) =>
    applyCoverage(resolveSingleEntry({ name: ft.name, category: "feat", raw: ft }, index, options))
  );

  // 5. Spells
  const spells = (characterJson.spells?.list ?? []).map((sp) =>
    resolveSingleEntry(
      { name: sp.name, category: "spell", level: sp.level, raw: sp },
      index,
      options
    )
  );

  // 6. Equipment / Items
  const items = (characterJson.items ?? []).map((it) =>
    resolveSingleEntry({ name: it.name, category: "item", raw: it }, index, options)
  );

  // 7. Summary counts
  const allEntries = [
    ...(species ? [species] : []),
    ...(background ? [background] : []),
    ...classes.flatMap((c) => [c.classEntry, ...(c.subclassEntry ? [c.subclassEntry] : [])]),
    ...features,
    ...feats,
    ...spells,
    ...items
  ];

  const summary = {
    total: allEntries.length,
    matched: 0,
    ambiguous: 0,
    fuzzy: 0,
    covered: 0,
    missing: 0
  };
  for (const e of allEntries) {
    if (Object.hasOwn(summary, e.status)) {
      summary[e.status]++;
    }
  }

  return {
    schemaVersion: characterJson.schemaVersion,
    character: {
      meta: characterJson.meta,
      abilities: characterJson.abilities,
      vitals: characterJson.vitals,
      defenses: characterJson.defenses,
      senses: characterJson.senses,
      proficiencies: characterJson.proficiencies,
      spellsMeta: {
        ability: characterJson.spells?.ability ?? "",
        spellSaveDc: characterJson.spells?.spellSaveDc ?? null,
        spellAttackBonus: characterJson.spells?.spellAttackBonus ?? null,
        slots: characterJson.spells?.slots ?? {}
      },
      currency: characterJson.currency,
      notes: characterJson.notes
    },
    identity: { species, background },
    classes,
    features,
    feats,
    spells,
    items,
    summary
  };
}
