import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { validateCharacterJson } from "../module/scripts/core/schemaValidator.js";
import { buildCompendiumIndex } from "../module/scripts/core/compendiumIndexer.js";
import { resolveCharacter } from "../module/scripts/core/candidateResolver.js";
import {
  buildConfirmedPlan,
  createWorkbenchState,
  setRowSelection
} from "../module/scripts/ui/workbenchState.js";
import { buildActorUpdate } from "../module/scripts/builder/statsMapper.js";
import { transformCompendiumItem } from "../module/scripts/builder/itemTransformer.js";
import { createStubItem } from "../module/scripts/builder/stubFactory.js";
import { reconstructActor } from "../module/scripts/builder/actorBuilder.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const scareKukraRaw = JSON.parse(
  readFileSync(resolve(__dirname, "../test-data/Scare Kukra.json"), "utf8")
);
const hallinaRaw = JSON.parse(
  readFileSync(resolve(__dirname, "../test-data/Hallina Goldflower.json"), "utf8")
);

const MOCK_DND5E_CONFIG = {
  languages: {
    standard: {
      children: {
        common: "Common",
        elvish: "Elvish",
        orc: "Orc",
        sign: "Common Sign Language"
      }
    },
    exotic: {
      children: {
        sylvan: "Sylvan"
      }
    }
  },
  weaponProficiencies: { sim: "Simple Weapons", mar: "Martial Weapons" },
  weaponIds: { dagger: "dagger", rapier: "rapier" },
  armorProficiencies: { lgt: "Light Armor", med: "Medium Armor", hvy: "Heavy Armor", shl: "Shields" },
  armorIds: {},
  conditionTypes: { charmed: "Charmed", poisoned: "Poisoned" },
  damageTypes: { fire: "Fire", poison: "Poison" },
  tools: {
    calligrapher: "Calligrapher's Supplies",
    thief: "Thieves' Tools",
    lute: "Lute",
    shawm: "Shawm",
    horn: "Horn",
    drum: "Drum",
    lyre: "Lyre"
  }
};

function makeMockActor(existingItems = [], usesV6Schema = true) {
  const calls = { deleted: [], updated: [], created: [] };
  const actor = {
    name: "Blank Actor",
    items: existingItems,
    system: {
      attributes: {
        senses: usesV6Schema ? { ranges: { darkvision: 0 }, units: "ft" } : { darkvision: 0, units: "ft" },
        movement: usesV6Schema ? { speeds: { walk: "30" }, units: "ft" } : { walk: 30, units: "ft" }
      }
    },
    async deleteEmbeddedDocuments(docName, ids) {
      calls.deleted.push({ docName, ids });
    },
    async update(data) {
      calls.updated.push(data);
    },
    async createEmbeddedDocuments(docName, docs, opts) {
      calls.created.push({ docName, docs, opts });
      return docs;
    }
  };
  return { actor, calls };
}

describe("Phase 3 — Stats Mapper (Scare Kukra & Hallina Goldflower)", () => {
  it("maps Scare Kukra stats, saves, tools, languages, condition immunities, and v6 senses", () => {
    const { data } = validateCharacterJson(scareKukraRaw);
    const { actor } = makeMockActor([], true);

    const { update, weaponProfKeys, warnings } = buildActorUpdate(
      {
        meta: data.meta,
        abilities: data.abilities,
        vitals: data.vitals,
        defenses: data.defenses,
        senses: data.senses,
        proficiencies: data.proficiencies,
        spellsMeta: data.spells,
        currency: data.currency,
        notes: data.notes
      },
      { dnd5eConfig: MOCK_DND5E_CONFIG, existingActor: actor }
    );

    assert.equal(warnings.length, 0);
    assert.equal(update.name, "Scare Kukra");
    assert.equal(update.system.abilities.cha.value, 16);
    assert.equal(update.system.abilities.cha.proficient, 1);
    assert.equal(update.system.abilities.str.proficient, 0);
    assert.equal(update.system.attributes.hp.max, 10);
    assert.equal(update.system.attributes.senses.ranges.darkvision, 60);
    assert.equal(update.system.attributes.movement.speeds.walk, "30");
    assert.equal(update.system.attributes.spellcasting, "cha");
    assert.equal(update.system.spells.spell1.value, 2);
    assert.deepEqual(update.system.traits.languages.value.sort(), ["common", "elvish", "sylvan"]);
    assert.equal(update.system.traits.ci.custom, "sleep");
    assert.equal(update.system.tools.calligrapher.value, 1);
    assert.equal(update.system.tools.lute.value, 1);
    assert.equal(update.system.currency.gp, 27);
    assert.ok(weaponProfKeys.has("sim"));
  });

  it("maps Hallina Goldflower level 3 expertise, specific weapon prof, 120ft darkvision, and empty spellcasting", () => {
    const { data } = validateCharacterJson(hallinaRaw);
    const { actor } = makeMockActor([], true);

    const { update, weaponProfKeys, warnings } = buildActorUpdate(
      {
        meta: data.meta,
        abilities: data.abilities,
        vitals: data.vitals,
        defenses: data.defenses,
        senses: data.senses,
        proficiencies: data.proficiencies,
        spellsMeta: data.spells,
        currency: data.currency,
        notes: data.notes
      },
      { dnd5eConfig: MOCK_DND5E_CONFIG, existingActor: actor }
    );

    assert.equal(warnings.length, 0);
    assert.equal(update.name, "Hallina Goldflower");
    assert.equal(update.system.skills.prf.value, 2); // Expertise
    assert.equal(update.system.skills.per.value, 2); // Expertise
    assert.equal(update.system.skills.ste.value, 1);
    assert.equal(update.system.attributes.hp.max, 24);
    assert.equal(update.system.attributes.senses.ranges.darkvision, 120);
    assert.equal(update.prototypeToken.sight.range, 120);
    assert.equal(update.system.attributes.spellcasting, undefined); // Empty in JSON -> not overwritten
    assert.deepEqual(update.system.traits.languages.value.sort(), ["common", "orc", "sign"]);
    assert.equal(update.system.tools.thief.value, 1);
    assert.equal(update.system.tools.lyre.value, 1);
    assert.ok(weaponProfKeys.has("sim"));
    assert.ok(weaponProfKeys.has("rapier"));
  });
});

describe("Phase 3 — Item Transformer, Stub Factory & End-to-End Actor Builder", () => {
  it("transforms classes, spells, weapons with proficiency, and flavor names", () => {
    const cls = transformCompendiumItem(
      { _id: "orig", name: "Bard", type: "class", system: { levels: 1 } },
      { inputName: "Bard", level: 3, uuid: "Compendium.x.Item.bard" }
    );
    assert.equal(cls._id, undefined);
    assert.equal(cls.system.levels, 3);

    const rapier = transformCompendiumItem(
      {
        _id: "rap",
        name: "Rapier",
        type: "weapon",
        system: { type: { value: "martialM", baseItem: "rapier" }, quantity: 1, container: "phbagEntertainer" }
      },
      { inputName: "Rapier", quantity: 1, uuid: "Compendium.x.Item.rap" },
      { weaponProfKeys: new Set(["sim", "rapier"]) }
    );
    assert.equal(rapier.system.proficient, 1);
    assert.equal(rapier.system.container, null);

    const stub = createStubItem({
      category: "subclass",
      inputName: "College of Dance",
      raw: { name: "Bard", subclass: "College of Dance" }
    });
    assert.equal(stub.type, "subclass");
    assert.equal(stub.name, "College of Dance");
    assert.equal(stub.flags["json-to-fvtt"].stub, true);
  });

  it("reconstructs Hallina Goldflower end-to-end in replace mode with embedded items and stubs", async () => {
    const { data } = validateCharacterJson(hallinaRaw);
    const mockPack = {
      collection: "dnd5e.content24",
      documentName: "Item",
      visible: true,
      metadata: { id: "dnd5e.content24", label: "SRD 5.2 (2024)", packageType: "system" },
      async getIndex() {
        return [
          { _id: "orc", name: "Orc", type: "race", system: { source: { rules: "2024" } } },
          { _id: "crim", name: "Criminal", type: "background", system: { source: { rules: "2024" } } },
          { _id: "bard", name: "Bard", type: "class", system: { source: { rules: "2024" } } },
          { _id: "rap", name: "Rapier", type: "weapon", system: { source: { rules: "2024" } } },
          { _id: "cod", name: "Cloud of Daggers", type: "spell", system: { level: 2, source: { rules: "2024" } } }
        ];
      }
    };

    const mockDocs = {
      "Compendium.dnd5e.content24.Item.orc": { _id: "orc", name: "Orc", type: "race", system: {} },
      "Compendium.dnd5e.content24.Item.crim": { _id: "crim", name: "Criminal", type: "background", system: {} },
      "Compendium.dnd5e.content24.Item.bard": { _id: "bard", name: "Bard", type: "class", system: { levels: 1 } },
      "Compendium.dnd5e.content24.Item.rap": {
        _id: "rap",
        name: "Rapier",
        type: "weapon",
        system: { type: { value: "martialM", baseItem: "rapier" }, quantity: 1 }
      },
      "Compendium.dnd5e.content24.Item.cod": {
        _id: "cod",
        name: "Cloud of Daggers",
        type: "spell",
        system: { level: 2, prepared: 0 }
      }
    };

    const index = await buildCompendiumIndex({ packs: [mockPack] });
    const plan = await resolveCharacter(data, index, {
      getDocument: async (uuid) => mockDocs[uuid] ?? null
    });
    const state = createWorkbenchState(plan);
    state.importMode = "replace";

    // Choose stub for missing subclass "College of Dance"
    const subRow = state.rows.find((r) => r.inputName === "College of Dance");
    assert.ok(subRow);
    setRowSelection(state, subRow.id, "__stub__");

    const confirmed = buildConfirmedPlan(state);
    const { actor, calls } = makeMockActor([{ id: "old1" }, { id: "old2" }], true);

    const report = await reconstructActor(actor, confirmed, {
      getDocument: async (uuid) => mockDocs[uuid] ?? null,
      dnd5eConfig: MOCK_DND5E_CONFIG
    });

    assert.equal(report.actorName, "Hallina Goldflower");
    assert.equal(report.deletedCount, 2);
    assert.equal(report.embeddedCount, 5);
    assert.equal(report.stubCount, 1);
    assert.equal(report.failedUuids.length, 0);

    assert.equal(calls.deleted.length, 1);
    assert.equal(calls.updated.length, 1);
    assert.equal(calls.created.length, 1);

    const createdDocs = calls.created[0].docs;
    const bardItem = createdDocs.find((d) => d.name === "Bard");
    assert.equal(bardItem.system.levels, 3);

    const codItem = createdDocs.find((d) => d.name === "Cloud of Daggers");
    assert.equal(codItem.system.prepared, 1);

    const stubItem = createdDocs.find((d) => d.name === "College of Dance");
    assert.equal(stubItem.type, "subclass");
  });
});
