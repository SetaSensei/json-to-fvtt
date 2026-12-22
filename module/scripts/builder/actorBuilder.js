import { buildActorUpdate } from "./statsMapper.js";
import { transformCompendiumItem } from "./itemTransformer.js";
import { createStubItem } from "./stubFactory.js";

const SECTION_ORDER = ["identity", "classes", "features", "feats", "spells", "items"];

function sectionRank(section) {
  const idx = SECTION_ORDER.indexOf(section);
  return idx >= 0 ? idx : SECTION_ORDER.length;
}

/**
 * Reconstruct a Foundry VTT dnd5e v4+/v6+ Character Actor from a DM-confirmed plan.
 *
 * @param {Actor} actor - Target Foundry Actor document
 * @param {object} confirmedPlan - Output of `buildConfirmedPlan(workbenchState)`
 * @param {object} [options]
 * @param {(uuid: string) => Promise<object | null>} [options.getDocument] - Defaults to `fromUuid`
 * @param {object} [options.dnd5eConfig] - Defaults to `CONFIG.DND5E`
 * @returns {Promise<{
 *   actorName: string,
 *   mode: string,
 *   deletedCount: number,
 *   embeddedCount: number,
 *   stubCount: number,
 *   skippedCount: number,
 *   failedUuids: string[],
 *   warnings: string[]
 * }>}
 */
export async function reconstructActor(actor, confirmedPlan, options = {}) {
  if (!actor) {
    throw new Error("Target actor is required for reconstruction.");
  }

  const getDocument =
    options.getDocument ?? (typeof globalThis.fromUuid === "function" ? globalThis.fromUuid : null);
  const warnings = [];
  const failedUuids = [];
  let deletedCount = 0;

  // 1. Optional clean-slate removal in "replace" mode
  if (confirmedPlan.importMode === "replace" && actor.items) {
    const existingIds = [...actor.items].map((i) => i.id ?? i._id).filter(Boolean);
    if (existingIds.length > 0) {
      await actor.deleteEmbeddedDocuments("Item", existingIds);
      deletedCount = existingIds.length;
    }
  }

  // 2. Build & apply core Actor stats, traits, proficiencies, currency, and token
  const { update, weaponProfKeys, warnings: statsWarnings } = buildActorUpdate(
    confirmedPlan.character,
    {
      dnd5eConfig: options.dnd5eConfig,
      existingActor: actor
    }
  );
  warnings.push(...statsWarnings);
  await actor.update(update);

  // 3. Hydrate and transform confirmed compendium items (ordered: identity -> classes -> features -> feats -> spells -> items)
  const orderedEmbeds = [...(confirmedPlan.itemsToEmbed ?? [])].sort(
    (a, b) => sectionRank(a.section) - sectionRank(b.section)
  );

  const itemsToCreate = [];
  let embeddedCount = 0;

  for (const entry of orderedEmbeds) {
    if (!entry.uuid || typeof getDocument !== "function") {
      failedUuids.push(entry.uuid ?? entry.inputName);
      warnings.push(`Could not resolve document for "${entry.inputName}" (${entry.uuid}).`);
      continue;
    }

    let doc = null;
    try {
      doc = await getDocument(entry.uuid);
    } catch (err) {
      warnings.push(`Failed loading "${entry.inputName}" (${entry.uuid}): ${err.message}`);
      failedUuids.push(entry.uuid);
      continue;
    }

    if (!doc) {
      warnings.push(`Compendium document not found for "${entry.inputName}" (${entry.uuid}).`);
      failedUuids.push(entry.uuid);
      continue;
    }

    const rawObj = typeof doc.toObject === "function" ? doc.toObject() : doc;
    const transformed = transformCompendiumItem(rawObj, entry, { weaponProfKeys });
    itemsToCreate.push(transformed);
    embeddedCount++;
  }

  // 4. Create placeholder stubs for DM-selected stub entries
  let stubCount = 0;
  for (const stubEntry of confirmedPlan.stubsToCreate ?? []) {
    itemsToCreate.push(createStubItem(stubEntry));
    stubCount++;
  }

  // 5. Embed all items onto the Actor in one batch
  if (itemsToCreate.length > 0) {
    await actor.createEmbeddedDocuments("Item", itemsToCreate, { keepId: false });
  }

  return {
    actorName: update.name,
    mode: confirmedPlan.importMode ?? "merge",
    deletedCount,
    embeddedCount,
    stubCount,
    skippedCount: confirmedPlan.skipped?.length ?? 0,
    failedUuids,
    warnings
  };
}
