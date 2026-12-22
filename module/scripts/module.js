import { validateCharacterJson } from "./core/schemaValidator.js";
import { buildCompendiumIndex } from "./core/compendiumIndexer.js";
import { resolveCharacter, resolveSingleEntry } from "./core/candidateResolver.js";
import { ReconstructionApp } from "./ui/reconstructionApp.js";
import { reconstructActor } from "./builder/actorBuilder.js";

export const MODULE_ID = "json-to-fvtt";

function registerSettings() {
  game.settings.register(MODULE_ID, "rulesPreference", {
    name: "JSON2FVTT.Settings.RulesPreference.Name",
    hint: "JSON2FVTT.Settings.RulesPreference.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      2024: "JSON2FVTT.Settings.RulesPreference.Choices.2024",
      2014: "JSON2FVTT.Settings.RulesPreference.Choices.2014",
      any: "JSON2FVTT.Settings.RulesPreference.Choices.any"
    },
    default: "2024"
  });

  game.settings.register(MODULE_ID, "excludedPacks", {
    name: "JSON2FVTT.Settings.ExcludedPacks.Name",
    hint: "JSON2FVTT.Settings.ExcludedPacks.Hint",
    scope: "world",
    config: false,
    type: Array,
    default: []
  });

  game.settings.register(MODULE_ID, "packPriority", {
    name: "JSON2FVTT.Settings.PackPriority.Name",
    hint: "JSON2FVTT.Settings.PackPriority.Hint",
    scope: "world",
    config: false,
    type: Array,
    default: []
  });
}

Hooks.once("init", () => {
  registerSettings();
  console.log(`${MODULE_ID} | Initialized`);
});

Hooks.once("ready", () => {
  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      validateCharacterJson,
      buildCompendiumIndex,
      resolveSingleEntry,
      resolveCharacter,
      reconstructActor,
      ReconstructionApp,
      openWorkbench(actor) {
        return new ReconstructionApp({ actor }).render(true);
      },
      async analyzeJson(rawJson, overrideOptions = {}) {
        const validation = validateCharacterJson(rawJson);
        if (!validation.valid) {
          throw new Error(validation.errors.join(" "));
        }
        const index = await buildCompendiumIndex({
          excludedPacks: game.settings.get(MODULE_ID, "excludedPacks"),
          packPriority: game.settings.get(MODULE_ID, "packPriority"),
          ...overrideOptions
        });
        const plan = await resolveCharacter(validation.data, index, {
          rulesPreference: game.settings.get(MODULE_ID, "rulesPreference"),
          ...overrideOptions
        });
        return { validation, index, plan };
      }
    };
  }
  console.log(`${MODULE_ID} | Ready`);
});

/**
 * Foundry VTT v13/v14 Actor Sheet header control integration.
 */
Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  const doc = app.document;
  if (!doc || doc.documentName !== "Actor" || doc.type !== "character") return;
  if (!game.user.isGM && !doc.isOwner) return;

  controls.push({
    icon: "fa-solid fa-file-import",
    label: "JSON2FVTT.HeaderButton",
    action: "j2f-import",
    onClick: () => {
      new ReconstructionApp({ actor: doc }).render(true);
    }
  });
});
