import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  assignManualCandidate,
  buildConfirmedPlan,
  computeWorkbenchCounts,
  createWorkbenchState,
  setRowIncluded,
  setRowSelection
} from "../module/scripts/ui/workbenchState.js";

function makeSamplePlan() {
  return {
    schemaVersion: "1.0",
    character: { meta: { name: "Scare Kukra" } },
    identity: {
      species: {
        inputName: "Elf",
        category: "species",
        status: "matched",
        selectedUuid: "Compendium.phb.Item.elf",
        candidates: [{ uuid: "Compendium.phb.Item.elf", name: "Elf", packLabel: "PHB" }],
        variants: { normalized: "elf" }
      },
      background: null
    },
    classes: [
      {
        level: 1,
        hitDie: "d8",
        classEntry: {
          inputName: "Bard",
          category: "class",
          status: "matched",
          selectedUuid: "Compendium.phb.Item.bard",
          candidates: [{ uuid: "Compendium.phb.Item.bard", name: "Bard", packLabel: "PHB" }],
          variants: { normalized: "bard" }
        },
        subclassEntry: null
      }
    ],
    features: [
      {
        inputName: "Darkvision",
        category: "feat",
        status: "covered",
        coveredBy: { sourceLabel: "Elf", sourceUuid: "Compendium.phb.Item.elf" },
        selectedUuid: "Compendium.phb.Item.dv",
        candidates: [{ uuid: "Compendium.phb.Item.dv", name: "Darkvision", packLabel: "PHB" }],
        variants: { normalized: "darkvision" }
      }
    ],
    feats: [],
    spells: [],
    items: [
      {
        inputName: "Mystery Relic",
        category: "item",
        status: "missing",
        selectedUuid: null,
        candidates: [],
        raw: { name: "Mystery Relic", quantity: 1 },
        variants: { normalized: "mystery relic", extractedQuantity: null }
      }
    ]
  };
}

describe("Phase 2 — Workbench State Manager", () => {
  it("initializes rows with matched/covered candidates embedded and missing items skipped by default", () => {
    const state = createWorkbenchState(makeSamplePlan());
    const counts = computeWorkbenchCounts(state);

    assert.equal(counts.total, 4);
    assert.equal(counts.toEmbed, 3); // Elf + Bard + Darkvision (covered with matched candidate)
    assert.equal(counts.toSkip, 1); // Mystery Relic (missing)
    assert.equal(counts.toStub, 0);
  });

  it("supports switching a missing row to stub or assigning a manual compendium pick", () => {
    const state = createWorkbenchState(makeSamplePlan());
    const missingRow = state.rows.find((r) => r.inputName === "Mystery Relic");

    // Choose stub
    setRowSelection(state, missingRow.id, "__stub__");
    assert.equal(missingRow.action, "stub");
    assert.equal(missingRow.included, true);

    let confirmed = buildConfirmedPlan(state);
    assert.equal(confirmed.stubsToCreate.length, 1);
    assert.equal(confirmed.stubsToCreate[0].inputName, "Mystery Relic");

    // Assign manual search candidate
    assignManualCandidate(state, missingRow.id, {
      uuid: "Compendium.world.custom.Item.relic1",
      name: "Astral Relic",
      type: "loot",
      packId: "world.custom",
      packLabel: "Custom Items",
      rules: "2024"
    });
    assert.equal(missingRow.action, "embed");
    assert.equal(missingRow.status, "matched");
    assert.equal(missingRow.selectedUuid, "Compendium.world.custom.Item.relic1");

    confirmed = buildConfirmedPlan(state);
    assert.equal(confirmed.itemsToEmbed.length, 4);
    assert.equal(confirmed.stubsToCreate.length, 0);
  });

  it("supports unchecking an included row and re-checking it", () => {
    const state = createWorkbenchState(makeSamplePlan());
    const bardRow = state.rows.find((r) => r.inputName === "Bard");

    setRowIncluded(state, bardRow.id, false);
    assert.equal(bardRow.action, "skip");
    assert.equal(bardRow.included, false);

    setRowIncluded(state, bardRow.id, true);
    assert.equal(bardRow.action, "embed");
    assert.equal(bardRow.included, true);
  });
});
