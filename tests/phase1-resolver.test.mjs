import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { validateCharacterJson } from "../module/scripts/core/schemaValidator.js";
import { buildSearchVariants } from "../module/scripts/core/nameNormalizer.js";
import { buildCompendiumIndex } from "../module/scripts/core/compendiumIndexer.js";
import { resolveCharacter, resolveSingleEntry } from "../module/scripts/core/candidateResolver.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const scareKukraRaw = JSON.parse(
  readFileSync(resolve(__dirname, "../test-data/Scare Kukra.json"), "utf8")
);

function makePack(collection, label, packageType, entries) {
  return {
    collection,
    documentName: "Item",
    visible: true,
    metadata: { id: collection, label, packageType, type: "Item" },
    async getIndex() {
      return entries.map((e, i) => ({
        _id: e._id ?? `id_${collection}_${i}`,
        uuid: `Compendium.${collection}.Item.${e._id ?? `id_${collection}_${i}`}`,
        name: e.name,
        type: e.type,
        img: e.img ?? "icons/svg/item-bag.svg",
        system: {
          source: { rules: e.rules ?? "" },
          level: e.level,
          identifier: e.identifier ?? ""
        }
      }));
    }
  };
}

function buildMockPacks() {
  const phb24 = makePack("dnd-players-handbook.content", "Player's Handbook (2024)", "module", [
    { _id: "elf24", name: "Elf", type: "race", rules: "2024" },
    { _id: "acolyte24", name: "Acolyte", type: "background", rules: "2024" },
    { _id: "bard24", name: "Bard", type: "class", rules: "2024" },
    { _id: "bi24", name: "Bardic Inspiration", type: "feat", rules: "2024" },
    { _id: "sc24", name: "Spellcasting", type: "feat", rules: "2024" },
    { _id: "dv24", name: "Darkvision", type: "feat", rules: "2024" },
    { _id: "el24", name: "Elven Lineage", type: "feat", rules: "2024" },
    { _id: "fa24", name: "Fey Ancestry", type: "feat", rules: "2024" },
    { _id: "ks24", name: "Keen Senses", type: "feat", rules: "2024" },
    { _id: "tr24", name: "Trance", type: "feat", rules: "2024" },
    { _id: "mic24", name: "Magic Initiate (Cleric)", type: "feat", rules: "2024" },
    { _id: "std24", name: "Spare the Dying", type: "spell", level: 0, rules: "2024" },
    { _id: "gui24", name: "Guidance", type: "spell", level: 0, rules: "2024" },
    { _id: "pre24", name: "Prestidigitation", type: "spell", level: 0, rules: "2024" },
    { _id: "mh24", name: "Mage Hand", type: "spell", level: 0, rules: "2024" },
    { _id: "vm24", name: "Vicious Mockery", type: "spell", level: 0, rules: "2024" },
    { _id: "hw24", name: "Healing Word", type: "spell", level: 1, rules: "2024" },
    { _id: "thl24", name: "Tasha's Hideous Laughter", type: "spell", level: 1, rules: "2024" },
    { _id: "ble24", name: "Bless", type: "spell", level: 1, rules: "2024" },
    { _id: "dw24", name: "Dissonant Whispers", type: "spell", level: 1, rules: "2024" },
    { _id: "cmd24", name: "Command", type: "spell", level: 1, rules: "2024" },
    { _id: "dag24", name: "Dagger", type: "weapon", rules: "2024" },
    { _id: "la24", name: "Leather Armor", type: "equipment", rules: "2024" },
    { _id: "cos24", name: "Costume", type: "equipment", rules: "2024" },
    { _id: "bl24", name: "Lantern, Bullseye", type: "equipment", rules: "2024" },
    { _id: "bp24", name: "Backpack", type: "container", rules: "2024" },
    { _id: "rob24", name: "Robe", type: "equipment", rules: "2024" },
    { _id: "emb24", name: "Emblem", type: "equipment", rules: "2024" }
  ]);

  const srd14 = makePack("dnd5e.items", "SRD 5.1 (2014)", "system", [
    { _id: "elf14", name: "Elf", type: "race", rules: "2014" },
    { _id: "bard14", name: "Bard", type: "class", rules: "2014" },
    { _id: "hw14", name: "Healing Word", type: "spell", level: 1, rules: "2014" },
    { _id: "dag14", name: "Dagger", type: "weapon", rules: "2014" }
  ]);

  return [srd14, phb24];
}

const MOCK_DOCS = {
  "Compendium.dnd-players-handbook.content.Item.bard24": {
    system: {
      advancement: [
        {
          type: "ItemGrant",
          configuration: {
            items: [
              { uuid: "Compendium.dnd-players-handbook.content.Item.bi24" },
              { uuid: "Compendium.dnd-players-handbook.content.Item.sc24" }
            ]
          }
        }
      ]
    }
  },
  "Compendium.dnd-players-handbook.content.Item.elf24": {
    system: {
      advancement: [
        {
          type: "ItemGrant",
          configuration: {
            items: [
              { uuid: "Compendium.dnd-players-handbook.content.Item.dv24" },
              { uuid: "Compendium.dnd-players-handbook.content.Item.el24" },
              { uuid: "Compendium.dnd-players-handbook.content.Item.fa24" },
              { uuid: "Compendium.dnd-players-handbook.content.Item.ks24" },
              { uuid: "Compendium.dnd-players-handbook.content.Item.tr24" }
            ]
          }
        }
      ]
    }
  },
  "Compendium.dnd-players-handbook.content.Item.acolyte24": {
    system: {
      advancement: [
        {
          type: "ItemGrant",
          configuration: {
            items: [{ uuid: "Compendium.dnd-players-handbook.content.Item.mic24" }]
          }
        }
      ]
    }
  }
};

describe("Phase 1 — Schema Validator & Name Normalizer", () => {
  it("validates Scare Kukra.json cleanly", () => {
    const res = validateCharacterJson(scareKukraRaw);
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.data.meta.name, "Scare Kukra");
  });

  it("rejects unsupported schemaVersion", () => {
    const res = validateCharacterJson({ schemaVersion: "2.0", meta: { name: "Test" } });
    assert.equal(res.valid, false);
    assert.ok(res.errors[0].includes("Unsupported schemaVersion"));
  });

  it("extracts flavor names, dash subtypes, quantities, and comma inversions", () => {
    const mi = buildSearchVariants("Magic Initiate - Cleric");
    assert.ok(mi.structuralVariants.includes("magic initiate (cleric)"));
    assert.ok(mi.structuralVariants.includes("magic initiate"));

    const qty = buildSearchVariants("Dagger (2)");
    assert.equal(qty.extractedQuantity, 2);
    assert.equal(qty.normalized, "dagger");

    const flavor = buildSearchVariants("Flame Tongue (Longsword)");
    assert.equal(flavor.hasFlavorName, true);
    assert.ok(flavor.structuralVariants.includes("longsword"));

    const lantern = buildSearchVariants("Bullseye Lantern");
    assert.ok(lantern.structuralVariants.includes("lantern, bullseye"));
  });
});

describe("Phase 1 — Compendium Indexer & Candidate Resolver on Scare Kukra.json", () => {
  it("resolves Scare Kukra with 2024 rules preference, aliases, and advancement coverage", async () => {
    const { data } = validateCharacterJson(scareKukraRaw);
    const index = await buildCompendiumIndex({ packs: buildMockPacks() });
    const plan = await resolveCharacter(data, index, {
      rulesPreference: "2024",
      getDocument: async (uuid) => MOCK_DOCS[uuid] ?? null
    });

    // Identity & Class prefer 2024 over 2014
    assert.equal(plan.identity.species.status, "matched");
    assert.equal(
      plan.identity.species.selectedUuid,
      "Compendium.dnd-players-handbook.content.Item.elf24"
    );
    assert.equal(plan.identity.species.candidates.length, 2);

    assert.equal(plan.identity.background.status, "matched");
    assert.equal(plan.classes[0].classEntry.status, "matched");
    assert.equal(
      plan.classes[0].classEntry.selectedUuid,
      "Compendium.dnd-players-handbook.content.Item.bard24"
    );

    // Alias resolution: Hideous Laughter -> Tasha's Hideous Laughter
    const hl = plan.spells.find((s) => s.inputName === "Hideous Laughter");
    assert.equal(hl.status, "matched");
    assert.equal(hl.candidates[0].name, "Tasha's Hideous Laughter");
    assert.equal(hl.candidates[0].tier, "alias");

    // Alias + comma inversion: Bullseye Lantern -> Lantern, Bullseye
    const lantern = plan.items.find((i) => i.inputName === "Bullseye Lantern");
    assert.equal(lantern.status, "matched");
    assert.equal(lantern.candidates[0].name, "Lantern, Bullseye");

    // Advancement coverage: Bardic Inspiration & Darkvision marked covered
    const bi = plan.features.find((f) => f.inputName === "Bardic Inspiration");
    assert.equal(bi.status, "covered");
    assert.equal(bi.coveredBy.sourceLabel, "Bard");

    const dv = plan.features.find((f) => f.inputName === "Darkvision");
    assert.equal(dv.status, "covered");
    assert.equal(dv.coveredBy.sourceLabel, "Elf");

    // Magic Initiate - Cleric resolved via alias/structural and marked covered by Acolyte
    const mi = plan.feats.find((f) => f.inputName === "Magic Initiate - Cleric");
    assert.equal(mi.status, "covered");
    assert.equal(mi.candidates[0].name, "Magic Initiate (Cleric)");
    assert.equal(mi.coveredBy.sourceLabel, "Acolyte");

    // Zero missing items across the entire character sheet!
    assert.equal(plan.summary.missing, 0);
  });

  it("handles fuzzy matches and missing homebrew items gracefully", async () => {
    const index = await buildCompendiumIndex({ packs: buildMockPacks() });

    const fuzzyRes = resolveSingleEntry(
      { name: "Dissonant Whisper", category: "spell", level: 1 },
      index
    );
    assert.equal(fuzzyRes.status, "fuzzy");
    assert.equal(fuzzyRes.candidates[0].name, "Dissonant Whispers");

    const missingRes = resolveSingleEntry(
      { name: "Blade of the Astral Penguin", category: "item" },
      index
    );
    assert.equal(missingRes.status, "missing");
    assert.equal(missingRes.candidates.length, 0);
  });
});
