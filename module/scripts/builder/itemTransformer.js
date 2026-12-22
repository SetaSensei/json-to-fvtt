const MODULE_ID = "json-to-fvtt";

/**
 * Transform a cloned compendium Item object before embedding on the target Actor.
 * Pure function (operates on a plain JS clone of `doc.toObject()`).
 *
 * @param {object} itemData - Deep clone of compendium `doc.toObject()`
 * @param {object} planEntry - Entry from `confirmedPlan.itemsToEmbed`
 * @param {object} [context]
 * @param {Set<string>} [context.weaponProfKeys] - Actor's mapped weapon proficiency keys
 * @returns {object}
 */
export function transformCompendiumItem(itemData, planEntry, context = {}) {
  const clone = structuredClone(itemData);
  delete clone._id;
  clone.folder = null;

  clone.system = clone.system ?? {};
  clone.flags = clone.flags ?? {};
  clone.flags[MODULE_ID] = {
    imported: true,
    stub: false,
    sourceName: planEntry.inputName ?? clone.name,
    sourceUuid: planEntry.uuid ?? ""
  };

  // Preserve custom flavor name (e.g., "Flame Tongue (Longsword)")
  if (planEntry.variants?.hasFlavorName && planEntry.inputName) {
    clone.name = planEntry.inputName;
  }

  // Class level
  if (clone.type === "class") {
    const level = planEntry.level ?? planEntry.raw?.level ?? 1;
    clone.system.levels = Math.max(1, Number(level) || 1);
  }

  // Spell preparation (compatible with both dnd5e v4/v5 and v6)
  if (clone.type === "spell") {
    const isPrepared = planEntry.raw?.prepared !== false;
    if ("prepared" in clone.system) {
      clone.system.prepared = isPrepared ? 1 : 0;
    }
    if (clone.system.preparation && typeof clone.system.preparation === "object") {
      clone.system.preparation.prepared = isPrepared;
    }
  }

  // Equipment / physical items: quantity, clear dangling pack container IDs, & weapon proficiency
  if (
    ["weapon", "equipment", "consumable", "tool", "container", "loot"].includes(clone.type)
  ) {
    const qty = planEntry.quantity ?? planEntry.raw?.quantity ?? 1;
    clone.system.quantity = Math.max(1, Number(qty) || 1);
    if ("container" in clone.system) {
      clone.system.container = null;
    }
  }

  if (clone.type === "weapon" && context.weaponProfKeys?.size > 0) {
    const profKeys = context.weaponProfKeys;
    const weaponType = clone.system.type?.value ?? "";
    const baseItem = clone.system.type?.baseItem ?? clone.system.identifier ?? "";
    const isSimple = weaponType === "simpleM" || weaponType === "simpleR";
    const isMartial = weaponType === "martialM" || weaponType === "martialR";

    if (
      (isSimple && profKeys.has("sim")) ||
      (isMartial && profKeys.has("mar")) ||
      (baseItem && profKeys.has(baseItem))
    ) {
      clone.system.proficient = 1;
    }
  }

  return clone;
}
