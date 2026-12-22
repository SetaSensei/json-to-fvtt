const SUPPORTED_SCHEMA_MAJOR = 1;
const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];

/**
 * Validate and normalize an intermediate character JSON payload.
 * @param {unknown} data
 * @returns {{ valid: boolean, errors: string[], warnings: string[], data: object | null }}
 */
export function validateCharacterJson(data) {
  const errors = [];
  const warnings = [];

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { valid: false, errors: ["JSON root must be an object."], warnings, data: null };
  }

  const versionStr = String(data.schemaVersion ?? "");
  const major = Number.parseInt(versionStr.split(".")[0], 10);
  if (!versionStr || Number.isNaN(major) || major !== SUPPORTED_SCHEMA_MAJOR) {
    errors.push(
      `Unsupported schemaVersion: expected ${SUPPORTED_SCHEMA_MAJOR}.x, got "${versionStr || "missing"}".`
    );
  }

  if (!data.meta || typeof data.meta !== "object") {
    errors.push("Missing required 'meta' object.");
  } else if (!data.meta.name || typeof data.meta.name !== "string") {
    warnings.push("Character 'meta.name' is missing; will default to 'Unknown'.");
  }

  if (!Array.isArray(data.classes) || data.classes.length === 0) {
    warnings.push("No classes found in 'classes' array.");
  }

  if (!data.abilities || typeof data.abilities !== "object") {
    warnings.push("Missing 'abilities' object.");
  } else {
    for (const key of ABILITY_KEYS) {
      if (typeof data.abilities[key] !== "number") {
        warnings.push(`Ability '${key}' is missing or not a number.`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, data: null };
  }

  const normalized = {
    schemaVersion: versionStr,
    source: data.source ?? "json-import",
    meta: {
      name: data.meta?.name?.trim() || "Unknown",
      background: data.meta?.background?.trim() || "",
      species: data.meta?.species?.trim() || "",
      alignment: data.meta?.alignment?.trim() || "",
      size: data.meta?.size?.trim() || "Medium",
      xp: Number.isFinite(data.meta?.xp) ? data.meta.xp : 0
    },
    classes: Array.isArray(data.classes) ? data.classes : [],
    abilities: data.abilities ?? {},
    vitals: data.vitals ?? {},
    defenses: {
      resistances: data.defenses?.resistances ?? [],
      vulnerabilities: data.defenses?.vulnerabilities ?? [],
      immunities: data.defenses?.immunities ?? [],
      conditionImmunities: data.defenses?.conditionImmunities ?? []
    },
    senses: data.senses ?? {},
    proficiencies: {
      saves: data.proficiencies?.saves ?? [],
      skills: data.proficiencies?.skills ?? {},
      languages: data.proficiencies?.languages ?? [],
      tools: data.proficiencies?.tools ?? [],
      weapons: data.proficiencies?.weapons ?? [],
      armor: data.proficiencies?.armor ?? []
    },
    items: Array.isArray(data.items) ? data.items : [],
    features: Array.isArray(data.features) ? data.features : [],
    feats: Array.isArray(data.feats) ? data.feats : [],
    spells: {
      ability: data.spells?.ability ?? "",
      spellSaveDc: data.spells?.spellSaveDc ?? null,
      spellAttackBonus: data.spells?.spellAttackBonus ?? null,
      slots: data.spells?.slots ?? {},
      list: Array.isArray(data.spells?.list) ? data.spells.list : []
    },
    currency: {
      cp: data.currency?.cp ?? 0,
      sp: data.currency?.sp ?? 0,
      ep: data.currency?.ep ?? 0,
      gp: data.currency?.gp ?? 0,
      pp: data.currency?.pp ?? 0
    },
    notes: {
      backstory: data.notes?.backstory ?? ""
    }
  };

  return { valid: true, errors, warnings, data: normalized };
}
