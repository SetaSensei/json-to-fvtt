const MODULE_ID = "json-to-fvtt";

const CATEGORY_TO_STUB_TYPE = {
  species: "race",
  background: "background",
  class: "class",
  subclass: "subclass",
  feat: "feat",
  spell: "spell",
  item: "loot"
};

/**
 * Create a minimal placeholder Foundry dnd5e v4+/v6+ Item document
 * when the DM selects "Create Placeholder Stub" for a missing/homebrew entry.
 *
 * @param {object} stubEntry - Entry from `confirmedPlan.stubsToCreate`
 * @returns {object}
 */
export function createStubItem(stubEntry) {
  const type = CATEGORY_TO_STUB_TYPE[stubEntry.category] ?? "loot";
  const name = stubEntry.inputName || "Unnamed Item";
  const sourceNote = stubEntry.raw?.source
    ? ` (Source: ${stubEntry.raw.source})`
    : "";

  const system = {
    description: {
      value: `<p><em>Placeholder created by JSON to Foundry${sourceNote}. Replace or fill in details as needed.</em></p>`
    }
  };

  if (type === "class") {
    system.levels = Math.max(1, Number(stubEntry.level ?? stubEntry.raw?.level ?? 1));
  } else if (type === "spell") {
    system.level = Number.isFinite(stubEntry.level) ? stubEntry.level : stubEntry.raw?.level ?? 0;
  } else if (type === "loot") {
    system.quantity = Math.max(1, Number(stubEntry.quantity ?? stubEntry.raw?.quantity ?? 1));
  }

  return {
    name,
    type,
    system,
    flags: {
      [MODULE_ID]: {
        imported: true,
        stub: true,
        sourceName: name
      }
    }
  };
}
