import { normalizeName } from "../core/nameNormalizer.js";

const SIZE_MAP = {
  tiny: "tiny",
  small: "sm",
  medium: "med",
  large: "lg",
  huge: "huge",
  gargantuan: "grg"
};

const LANGUAGE_ALIASES = {
  common: "common",
  "common sign language": "sign",
  "thieves' cant": "cant",
  "thieves cant": "cant",
  "deep speech": "deep",
  dwarvish: "dwarvish",
  elvish: "elvish",
  giant: "giant",
  gnomish: "gnomish",
  goblin: "goblin",
  halfling: "halfling",
  orc: "orc",
  abyssal: "abyssal",
  celestial: "celestial",
  draconic: "draconic",
  druidic: "druidic",
  infernal: "infernal",
  primordial: "primordial",
  sylvan: "sylvan",
  undercommon: "undercommon"
};

const WEAPON_PROF_ALIASES = {
  simple: "sim",
  "simple weapons": "sim",
  martial: "mar",
  "martial weapons": "mar",
  "hand crossbow": "handcrossbow",
  "heavy crossbow": "heavycrossbow",
  "light crossbow": "lightcrossbow"
};

const ARMOR_PROF_ALIASES = {
  light: "lgt",
  "light armor": "lgt",
  medium: "med",
  "medium armor": "med",
  heavy: "hvy",
  "heavy armor": "hvy",
  shield: "shl",
  shields: "shl"
};

const TOOL_ALIASES = {
  "alchemist's supplies": "alchemist",
  "brewer's supplies": "brewer",
  "calligrapher's supplies": "calligrapher",
  "carpenter's tools": "carpenter",
  "cartographer's tools": "cartographer",
  "cobbler's tools": "cobbler",
  "cook's utensils": "cook",
  "glassblower's tools": "glassblower",
  "jeweler's tools": "jeweler",
  "leatherworker's tools": "leatherworker",
  "mason's tools": "mason",
  "painter's supplies": "painter",
  "potter's tools": "potter",
  "smith's tools": "smith",
  "tinker's tools": "tinker",
  "weaver's tools": "weaver",
  "woodcarver's tools": "woodcarver",
  "disguise kit": "disg",
  "forgery kit": "forg",
  "herbalism kit": "herb",
  "navigator's tools": "navg",
  "poisoner's kit": "pois",
  "thieves' tools": "thief",
  "dice set": "dice",
  "dragonchess set": "chess",
  "playing card set": "card",
  "three-dragon ante set": "card",
  bagpipes: "bagpipes",
  drum: "drum",
  dulcimer: "dulcimer",
  flute: "flute",
  horn: "horn",
  lute: "lute",
  lyre: "lyre",
  "pan flute": "panflute",
  shawm: "shawm",
  viol: "viol"
};

const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];

/**
 * Collect valid keys from a nested dnd5e CONFIG dictionary (e.g. languages has children).
 * @param {object | undefined} configObj
 * @returns {Set<string>}
 */
function collectConfigKeys(configObj) {
  const keys = new Set();
  if (!configObj || typeof configObj !== "object") return keys;
  for (const [k, v] of Object.entries(configObj)) {
    keys.add(k);
    if (v && typeof v === "object" && v.children && typeof v.children === "object") {
      for (const childKey of collectConfigKeys(v.children)) {
        keys.add(childKey);
      }
    }
  }
  return keys;
}

/**
 * Map a list of proficiency strings into `{ value: string[], custom: string }`
 * (reusing vttes-to-foundry's valid + custom split philosophy).
 */
function splitKnownAndCustom(rawList, aliasMap, knownKeys) {
  const valid = new Set();
  const custom = [];

  for (const raw of rawList ?? []) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    const norm = normalizeName(trimmed);
    const mapped = aliasMap[norm] ?? norm.replace(/\s+/g, "");

    if (knownKeys.size > 0) {
      if (knownKeys.has(mapped)) {
        valid.add(mapped);
      } else if (knownKeys.has(norm)) {
        valid.add(norm);
      } else {
        custom.push(trimmed);
      }
    } else if (aliasMap[norm]) {
      valid.add(aliasMap[norm]);
    } else {
      custom.push(trimmed);
    }
  }

  return {
    value: [...valid],
    custom: custom.join(";")
  };
}

/**
 * Map tool proficiency names to `dnd5e` v4+/v6+ `system.tools` entries.
 * @param {string[]} toolNames
 * @param {object} [dnd5eConfig]
 * @returns {{ tools: Record<string, { value: number }>, unmapped: string[] }}
 */
export function mapToolProficiencies(toolNames, dnd5eConfig = {}) {
  const knownTools = new Set([
    ...Object.keys(dnd5eConfig.tools ?? {}),
    ...Object.keys(dnd5eConfig.toolIds ?? {})
  ]);
  const tools = {};
  const unmapped = [];

  for (const raw of toolNames ?? []) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    const norm = normalizeName(trimmed);
    const mapped = TOOL_ALIASES[norm] ?? norm.replace(/[^a-z0-9]/g, "");

    if (knownTools.size > 0) {
      if (knownTools.has(mapped)) {
        tools[mapped] = { value: 1 };
      } else if (TOOL_ALIASES[norm]) {
        tools[TOOL_ALIASES[norm]] = { value: 1 };
      } else {
        unmapped.push(trimmed);
      }
    } else if (TOOL_ALIASES[norm]) {
      tools[TOOL_ALIASES[norm]] = { value: 1 };
    } else {
      unmapped.push(trimmed);
    }
  }

  return { tools, unmapped };
}

/**
 * Build a Foundry VTT dnd5e v4+/v6+ Actor update payload from the character section
 * of a ConfirmedPlan.
 *
 * @param {object} character - `confirmedPlan.character`
 * @param {object} [options]
 * @param {object} [options.dnd5eConfig] - Defaults to `CONFIG.DND5E`
 * @param {object} [options.existingActor] - Target actor (used to detect v4 vs v6 senses shape)
 * @returns {{ update: object, weaponProfKeys: Set<string>, warnings: string[] }}
 */
export function buildActorUpdate(character, options = {}) {
  const dnd5eConfig = options.dnd5eConfig ?? globalThis.CONFIG?.DND5E ?? {};
  const existingActor = options.existingActor ?? null;
  const warnings = [];

  const meta = character.meta ?? {};
  const abilitiesRaw = character.abilities ?? {};
  const vitals = character.vitals ?? {};
  const defenses = character.defenses ?? {};
  const senses = character.senses ?? {};
  const prof = character.proficiencies ?? {};
  const spellsMeta = character.spellsMeta ?? {};
  const currency = character.currency ?? {};
  const notes = character.notes ?? {};

  // 1. Abilities & Saving Throw Proficiencies
  const saveSet = new Set((prof.saves ?? []).map((s) => String(s).toLowerCase()));
  const abilities = {};
  for (const ab of ABILITY_KEYS) {
    if (typeof abilitiesRaw[ab] === "number") {
      abilities[ab] = {
        value: abilitiesRaw[ab],
        proficient: saveSet.has(ab) ? 1 : 0
      };
    }
  }

  // 2. Skills (1 = proficient, 2 = expertise, 0.5 = half)
  const skills = {};
  for (const [sk, mult] of Object.entries(prof.skills ?? {})) {
    if (typeof mult === "number" && mult > 0) {
      skills[sk] = { value: mult };
    }
  }

  // 3. Proficiencies & Defenses (valid + custom split)
  const knownLanguages = collectConfigKeys(dnd5eConfig.languages);
  const languages = splitKnownAndCustom(prof.languages, LANGUAGE_ALIASES, knownLanguages);

  const knownWeapons = new Set([
    ...Object.keys(dnd5eConfig.weaponProficiencies ?? {}),
    ...Object.keys(dnd5eConfig.weaponIds ?? {}),
    "sim",
    "mar"
  ]);
  const weaponProf = splitKnownAndCustom(prof.weapons, WEAPON_PROF_ALIASES, knownWeapons);

  const knownArmor = new Set([
    ...Object.keys(dnd5eConfig.armorProficiencies ?? {}),
    ...Object.keys(dnd5eConfig.armorIds ?? {}),
    "lgt",
    "med",
    "hvy",
    "shl"
  ]);
  const armorProf = splitKnownAndCustom(prof.armor, ARMOR_PROF_ALIASES, knownArmor);

  const knownConditions = collectConfigKeys(dnd5eConfig.conditionTypes);
  const ci = splitKnownAndCustom(defenses.conditionImmunities, {}, knownConditions);

  const knownDamage = collectConfigKeys(dnd5eConfig.damageTypes);
  const dr = splitKnownAndCustom(defenses.resistances, {}, knownDamage);
  const dv = splitKnownAndCustom(defenses.vulnerabilities, {}, knownDamage);
  const di = splitKnownAndCustom(defenses.immunities, {}, knownDamage);

  const { tools, unmapped: unmappedTools } = mapToolProficiencies(prof.tools, dnd5eConfig);
  if (unmappedTools.length > 0) {
    warnings.push(`Unmapped tool proficiencies: ${unmappedTools.join(", ")}`);
  }

  // 4. Senses & Movement (handle both dnd5e v4/v5 flat fields and v6 nested ranges/speeds)
  const darkvision = Number.isFinite(senses.darkvision) ? senses.darkvision : 0;
  const existingSenses = existingActor?.system?.attributes?.senses ?? {};
  const usesNestedRanges = Boolean(existingSenses && typeof existingSenses.ranges === "object");
  const sensesUpdate = usesNestedRanges
    ? { ranges: { darkvision }, units: "ft" }
    : { darkvision, units: "ft" };

  const walkSpeed = Number.isFinite(vitals.speed) ? vitals.speed : 30;
  const existingMovement = existingActor?.system?.attributes?.movement ?? {};
  const usesNestedSpeeds = Boolean(existingMovement && typeof existingMovement.speeds === "object");
  const movementUpdate = usesNestedSpeeds
    ? { speeds: { walk: String(walkSpeed) }, units: "ft" }
    : { walk: walkSpeed, units: "ft" };

  // 5. Attributes
  const attributes = {
    hp: {
      value: Number.isFinite(vitals.hpCurrent) ? vitals.hpCurrent : vitals.hpMax ?? 0,
      max: Number.isFinite(vitals.hpMax) ? vitals.hpMax : 0,
      temp: Number.isFinite(vitals.hpTemp) ? vitals.hpTemp : 0
    },
    movement: movementUpdate,
    senses: sensesUpdate
  };

  if (spellsMeta.ability && ABILITY_KEYS.includes(spellsMeta.ability.toLowerCase())) {
    attributes.spellcasting = spellsMeta.ability.toLowerCase();
  }

  // 5b. Initial Spell Slot Values (so characters start with slots available, not 0)
  const spells = {};
  for (const [lvlKey, slotCount] of Object.entries(spellsMeta.slots ?? {})) {
    const lvl = Number.parseInt(lvlKey, 10);
    if (lvl >= 1 && lvl <= 9 && Number.isFinite(slotCount) && slotCount > 0) {
      spells[`spell${lvl}`] = { value: slotCount };
    }
  }

  // 6. Details
  const details = {
    alignment: meta.alignment ?? "",
    xp: { value: Number.isFinite(meta.xp) ? meta.xp : 0 }
  };
  if (notes.backstory) {
    const escaped = String(notes.backstory)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    details.biography = { value: `<p>${escaped}</p>` };
  }

  // 7. Size
  const sizeCode = SIZE_MAP[normalizeName(meta.size ?? "medium")] ?? "med";

  // 8. Prototype Token
  const prototypeToken = {
    name: meta.name || existingActor?.name || "Unknown"
  };
  if (darkvision > 0) {
    prototypeToken.sight = {
      enabled: true,
      range: darkvision,
      visionMode: "darkvision"
    };
  }

  const update = {
    name: meta.name || existingActor?.name || "Unknown",
    prototypeToken,
    system: {
      abilities,
      attributes,
      details,
      skills,
      tools,
      ...(Object.keys(spells).length > 0 ? { spells } : {}),
      currency: {
        cp: currency.cp ?? 0,
        sp: currency.sp ?? 0,
        ep: currency.ep ?? 0,
        gp: currency.gp ?? 0,
        pp: currency.pp ?? 0
      },
      traits: {
        size: sizeCode,
        languages,
        weaponProf,
        armorProf,
        ci,
        dr,
        dv,
        di
      }
    }
  };

  return {
    update,
    weaponProfKeys: new Set(weaponProf.value),
    warnings
  };
}
