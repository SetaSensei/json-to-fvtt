import { normalizeName, stripPunctuation } from "./nameNormalizer.js";

// Request "system.source" (not "system.source.rules") because dnd5e already
// registers "system.source" in CONFIG.Item.compendiumIndexFields; requesting a
// child path causes Foundry's projection builder to call setProperty on `1`.
export const INDEX_FIELDS = [
  "type",
  "img",
  "system.source",
  "system.level",
  "system.identifier"
];

/**
 * Determine default pack tier (lower number = higher priority).
 * @param {object} pack
 * @param {string[]} packPriority
 * @returns {number}
 */
function computePackPriority(pack, packPriority = []) {
  const packId = pack.collection ?? pack.metadata?.id ?? "";
  const explicitIdx = packPriority.indexOf(packId);
  if (explicitIdx >= 0) {
    return explicitIdx;
  }

  const baseOffset = packPriority.length + 10;
  const packageType = pack.metadata?.packageType ?? "";
  const idLower = packId.toLowerCase();

  if (packageType === "world") return baseOffset;
  if (idLower.includes("monsterfeature")) return baseOffset + 50;
  if (idLower.includes("2024") || idLower.includes("24") || idLower.includes("players-handbook")) {
    return baseOffset + 10;
  }
  if (packageType === "module") return baseOffset + 20;
  if (packageType === "system") return baseOffset + 30;
  return baseOffset + 40;
}

/**
 * Extract rules edition ("2024", "2014", or "") from an index entry or pack metadata.
 * @param {object} entry
 * @param {object} pack
 * @returns {string}
 */
function inferRulesVersion(entry, pack) {
  const explicit = entry?.system?.source?.rules;
  if (explicit) return String(explicit);

  const packId = (pack.collection ?? pack.metadata?.id ?? "").toLowerCase();
  const packLabel = (pack.metadata?.label ?? "").toLowerCase();
  if (packId.includes("24") || packLabel.includes("2024")) return "2024";
  if (packId.includes("14") || packLabel.includes("2014")) return "2014";
  return "";
}

/**
 * Compendium index cache optimized for fast multi-tier candidate resolution.
 */
export class CompendiumIndex {
  constructor() {
    /** @type {Array<{ id: string, label: string, packageType: string, priority: number, count: number }>} */
    this.packs = [];
    /** @type {Map<string, object[]>} */
    this.entriesByType = new Map();
    /** @type {Map<string, Map<string, object[]>>} */
    this.byNormalizedName = new Map();
    /** @type {Map<string, Map<string, object[]>>} */
    this.byStrippedName = new Map();
    /** @type {Map<string, object>} */
    this.byUuid = new Map();
  }

  /**
   * Add a single indexed entry.
   * @param {object} entry
   */
  addEntry(entry) {
    const type = entry.type;
    if (!type) return;

    if (!this.entriesByType.has(type)) {
      this.entriesByType.set(type, []);
      this.byNormalizedName.set(type, new Map());
      this.byStrippedName.set(type, new Map());
    }

    this.entriesByType.get(type).push(entry);

    const normMap = this.byNormalizedName.get(type);
    if (!normMap.has(entry.normalizedName)) normMap.set(entry.normalizedName, []);
    normMap.get(entry.normalizedName).push(entry);

    const stripMap = this.byStrippedName.get(type);
    if (entry.strippedName) {
      if (!stripMap.has(entry.strippedName)) stripMap.set(entry.strippedName, []);
      stripMap.get(entry.strippedName).push(entry);
    }

    this.byUuid.set(entry.uuid, entry);
  }

  /**
   * Exact lookup by normalized name across allowed Foundry Item types.
   * @param {string} normalizedName
   * @param {string[]} allowedTypes
   * @returns {object[]}
   */
  findByNormalizedName(normalizedName, allowedTypes) {
    const results = [];
    for (const type of allowedTypes) {
      const hits = this.byNormalizedName.get(type)?.get(normalizedName);
      if (hits) results.push(...hits);
    }
    return results;
  }

  /**
   * Punctuation-insensitive lookup across allowed Foundry Item types.
   * @param {string} strippedName
   * @param {string[]} allowedTypes
   * @returns {object[]}
   */
  findByStrippedName(strippedName, allowedTypes) {
    const results = [];
    for (const type of allowedTypes) {
      const hits = this.byStrippedName.get(type)?.get(strippedName);
      if (hits) results.push(...hits);
    }
    return results;
  }

  /**
   * Return all entries matching any of the allowed Item types.
   * @param {string[]} allowedTypes
   * @returns {object[]}
   */
  getAllOfTypes(allowedTypes) {
    const results = [];
    for (const type of allowedTypes) {
      const list = this.entriesByType.get(type);
      if (list) results.push(...list);
    }
    return results;
  }

  /**
   * Look up a cached entry by its Compendium UUID.
   * @param {string} uuid
   * @returns {object | null}
   */
  getByUuid(uuid) {
    return this.byUuid.get(uuid) ?? null;
  }
}

/**
 * Scan Foundry Item compendiums and build a CompendiumIndex.
 *
 * @param {object} [options]
 * @param {Iterable<object>} [options.packs] - Defaults to `game.packs`
 * @param {string[]} [options.excludedPacks] - Pack collection IDs to skip
 * @param {string[]} [options.packPriority] - Ordered pack collection IDs (highest priority first)
 * @returns {Promise<CompendiumIndex>}
 */
export async function buildCompendiumIndex(options = {}) {
  const {
    packs = globalThis.game?.packs ?? [],
    excludedPacks = [],
    packPriority = []
  } = options;

  const excludedSet = new Set(excludedPacks);
  const index = new CompendiumIndex();

  const itemPacks = [];
  for (const pack of packs) {
    const docName = pack.documentName ?? pack.metadata?.type;
    const packId = pack.collection ?? pack.metadata?.id;
    if (docName !== "Item" || !packId) continue;
    if (excludedSet.has(packId)) continue;
    if (pack.visible === false) continue;
    itemPacks.push(pack);
  }

  // Sort packs by priority so index order naturally reflects priority
  itemPacks.sort(
    (a, b) => computePackPriority(a, packPriority) - computePackPriority(b, packPriority)
  );

  for (const pack of itemPacks) {
    const packId = pack.collection ?? pack.metadata?.id;
    const packLabel = pack.metadata?.label ?? packId;
    const packageType = pack.metadata?.packageType ?? "module";
    const priority = computePackPriority(pack, packPriority);

    let rawIndex;
    try {
      rawIndex = await pack.getIndex({ fields: INDEX_FIELDS });
    } catch (err) {
      console.warn(
        `json-to-fvtt | Failed to fetch custom index fields for "${packId}", falling back to default index:`,
        err
      );
      rawIndex = await pack.getIndex();
    }
    let count = 0;

    for (const raw of rawIndex) {
      if (!raw?.name || !raw?.type) continue;
      const normalized = normalizeName(raw.name);
      const uuid = raw.uuid ?? `Compendium.${packId}.Item.${raw._id}`;

      index.addEntry({
        _id: raw._id,
        uuid,
        name: raw.name,
        normalizedName: normalized,
        strippedName: stripPunctuation(normalized),
        type: raw.type,
        img: raw.img ?? "",
        packId,
        packLabel,
        packPriority: priority,
        rules: inferRulesVersion(raw, pack),
        level: typeof raw.system?.level === "number" ? raw.system.level : null,
        identifier: raw.system?.identifier ?? ""
      });
      count++;
    }

    index.packs.push({
      id: packId,
      label: packLabel,
      packageType,
      priority,
      count
    });
  }

  return index;
}
