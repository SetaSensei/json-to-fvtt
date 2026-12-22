import { validateCharacterJson } from "../core/schemaValidator.js";
import { buildCompendiumIndex } from "../core/compendiumIndexer.js";
import { resolveCharacter } from "../core/candidateResolver.js";
import {
  assignManualCandidate,
  buildConfirmedPlan,
  computeWorkbenchCounts,
  createWorkbenchState,
  getRow,
  setRowIncluded,
  setRowSelection
} from "./workbenchState.js";
import { CompendiumSearchApp } from "./compendiumSearchApp.js";
import { reconstructActor } from "../builder/actorBuilder.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const MODULE_ID = "json-to-fvtt";

const STATUS_LABEL_KEYS = {
  matched: "JSON2FVTT.Status.Matched",
  ambiguous: "JSON2FVTT.Status.Ambiguous",
  fuzzy: "JSON2FVTT.Status.Fuzzy",
  covered: "JSON2FVTT.Status.Covered",
  missing: "JSON2FVTT.Status.Missing"
};

const SECTION_DEFS = [
  { key: "identity", titleKey: "JSON2FVTT.Workbench.SectionIdentity", open: true },
  { key: "classes", titleKey: "JSON2FVTT.Workbench.SectionClasses", open: true },
  { key: "features", titleKey: "JSON2FVTT.Workbench.SectionFeatures", open: true },
  { key: "feats", titleKey: "JSON2FVTT.Workbench.SectionFeats", open: true },
  { key: "spells", titleKey: "JSON2FVTT.Workbench.SectionSpells", open: true },
  { key: "items", titleKey: "JSON2FVTT.Workbench.SectionEquipment", open: true }
];

/**
 * Two-step Handlebars ApplicationV2 window for assisted JSON character reconstruction:
 *   Step 1 ("import"):    Load JSON, validate, select rules preference & packs
 *   Step 2 ("workbench"): Review ranked candidates, swap/search/skip, confirm
 */
export class ReconstructionApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["j2f-app"],
    position: {
      width: 780,
      height: "auto"
    },
    window: {
      title: "JSON2FVTT.Workbench.WindowTitle",
      icon: "fa-solid fa-file-import",
      resizable: true
    },
    actions: {
      selectPcPacks: ReconstructionApp.#onSelectPcPacks,
      selectAllPacks: ReconstructionApp.#onSelectAllPacks,
      analyze: ReconstructionApp.#onAnalyze,
      backToImport: ReconstructionApp.#onBackToImport,
      previewItem: ReconstructionApp.#onPreviewItem,
      searchCompendium: ReconstructionApp.#onSearchCompendium,
      reconstruct: ReconstructionApp.#onReconstruct
    }
  };

  static PARTS = {
    import: {
      template: "modules/json-to-fvtt/templates/import-dialog.hbs"
    },
    workbench: {
      template: "modules/json-to-fvtt/templates/workbench.hbs"
    }
  };

  /**
   * @param {object} options
   * @param {Actor} options.actor - Target Foundry Character Actor
   */
  constructor(options = {}) {
    super(options);
    this.actor = options.actor;
    this.step = "import";

    // Step 1 state
    this.validatedData = null;
    this.validationWarnings = [];
    this.fileError = "";
    this.rulesPreference = game.settings.get(MODULE_ID, "rulesPreference") || "2024";
    this.excludedPacks = new Set(this.#initialExcludedPacks());

    // Step 2 state
    this.compendiumIndex = null;
    this.workbenchState = null;
  }

  get title() {
    const base = game.i18n.localize("JSON2FVTT.Workbench.WindowTitle");
    return this.actor ? `${base} — ${this.actor.name}` : base;
  }

  #initialExcludedPacks() {
    const saved = game.settings.get(MODULE_ID, "excludedPacks") ?? [];
    if (saved.length > 0) return saved;
    // Default: exclude monster feature packs for PC reconstruction
    const defaults = [];
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      if (pack.collection.toLowerCase().includes("monsterfeature")) {
        defaults.push(pack.collection);
      }
    }
    return defaults;
  }

  _replaceHTML(result, content, options) {
    super._replaceHTML(result, content, options);
    // Remove any previously rendered step part that is no longer active.
    for (const child of [...content.children]) {
      const partId = child.dataset?.applicationPart;
      if (partId && !(partId in result)) {
        child.remove();
      }
    }
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (this.step === "import") {
      return { import: parts.import };
    }
    return { workbench: parts.workbench };
  }

  async _prepareContext(options) {
    if (this.step === "import") {
      return this.#prepareImportContext();
    }
    return this.#prepareWorkbenchContext();
  }

  #prepareImportContext() {
    const packs = [];
    for (const pack of game.packs) {
      if (pack.documentName !== "Item" || pack.visible === false) continue;
      packs.push({
        id: pack.collection,
        label: pack.metadata?.label ?? pack.collection,
        checked: !this.excludedPacks.has(pack.collection)
      });
    }
    packs.sort((a, b) => a.label.localeCompare(b.label));

    const rulesChoices = [
      { value: "2024", label: "JSON2FVTT.Settings.RulesPreference.Choices.2024" },
      { value: "2014", label: "JSON2FVTT.Settings.RulesPreference.Choices.2014" },
      { value: "any", label: "JSON2FVTT.Settings.RulesPreference.Choices.any" }
    ].map((c) => ({ ...c, selected: c.value === this.rulesPreference }));

    let preview = null;
    if (this.validatedData) {
      const d = this.validatedData;
      const classSummary = d.classes
        .map((c) => `${c.name}${c.subclass ? ` (${c.subclass})` : ""} ${c.level}`)
        .join(" / ");
      const parts = [d.meta.species, classSummary, d.meta.background].filter(Boolean);
      preview = {
        name: d.meta.name,
        summaryLine: parts.join(" · "),
        featureCount: (d.features?.length ?? 0) + (d.feats?.length ?? 0),
        spellCount: d.spells?.list?.length ?? 0,
        itemCount: d.items?.length ?? 0,
        warnings: this.validationWarnings
      };
    }

    const selectedPackCount = packs.filter((p) => p.checked).length;

    return {
      fileError: this.fileError,
      preview,
      packs,
      selectedPackCount,
      rulesChoices,
      canAnalyze: Boolean(this.validatedData && selectedPackCount > 0)
    };
  }

  #prepareWorkbenchContext() {
    const state = this.workbenchState;
    const counts = computeWorkbenchCounts(state);
    const char = state.plan.character;
    const classStr = (state.plan.classes ?? [])
      .map((c) => `${c.classEntry?.inputName ?? ""} ${c.level}`)
      .join(" / ");
    const characterHeader = [char.meta.name, char.meta.species, classStr, char.meta.background]
      .filter(Boolean)
      .join(" · ");

    const stubLabel = game.i18n.localize("JSON2FVTT.Workbench.OptionStub");
    const skipLabel = game.i18n.localize("JSON2FVTT.Workbench.OptionSkip");

    const sections = SECTION_DEFS.map((def) => {
      const rows = state.rows
        .filter((r) => r.section === def.key)
        .filter((r) => state.showCovered || r.status !== "covered")
        .map((r) => {
          const options = r.candidates.map((c) => {
            const rulesTag = c.rules ? ` [${c.rules}]` : "";
            return {
              value: c.uuid,
              label: `${c.name} — ${c.packLabel}${rulesTag}`,
              selected: r.action === "embed" && r.selectedUuid === c.uuid
            };
          });
          options.push({
            value: "__stub__",
            label: stubLabel,
            selected: r.action === "stub"
          });
          options.push({
            value: "__skip__",
            label: skipLabel,
            selected: r.action === "skip"
          });

          const coveredNote = r.coveredBy
            ? game.i18n.format("JSON2FVTT.Workbench.CoveredBy", { source: r.coveredBy.sourceLabel })
            : "";

          return {
            id: r.id,
            inputName: r.inputName,
            subtitle: r.subtitle,
            coveredNote,
            status: r.status,
            statusLabelKey: STATUS_LABEL_KEYS[r.status] ?? "JSON2FVTT.Status.Missing",
            included: r.included,
            canPreview: Boolean(r.action === "embed" && r.selectedUuid),
            options
          };
        });

      return {
        key: def.key,
        titleKey: def.titleKey,
        open: def.open,
        rows
      };
    });

    const statsSummary = this.#formatStatsSummary(char);

    return {
      characterHeader,
      counts,
      showCovered: state.showCovered,
      sections,
      statsSummary,
      isMergeMode: state.importMode === "merge",
      isReplaceMode: state.importMode === "replace"
    };
  }

  #formatStatsSummary(char) {
    const ab = char.abilities ?? {};
    const abilities = ["str", "dex", "con", "int", "wis", "cha"]
      .map((k) => `${k.toUpperCase()} ${ab[k] ?? "—"}`)
      .join(" · ");

    const v = char.vitals ?? {};
    const vitalsParts = [];
    if (v.hpMax != null) vitalsParts.push(`HP ${v.hpCurrent ?? v.hpMax}/${v.hpMax}`);
    if (v.ac != null) vitalsParts.push(`AC ${v.ac}`);
    if (v.speed != null) vitalsParts.push(`Speed ${v.speed} ft`);
    if (char.senses?.darkvision) vitalsParts.push(`Darkvision ${char.senses.darkvision} ft`);

    const prof = char.proficiencies ?? {};
    const saves = (prof.saves ?? []).map((s) => s.toUpperCase()).join(", ") || "—";
    const skills =
      Object.entries(prof.skills ?? {})
        .map(([k, mult]) => (mult >= 2 ? `${k} (x2)` : k))
        .join(", ") || "—";

    const profParts = [
      ...(prof.languages ?? []),
      ...(prof.tools ?? []),
      ...(prof.weapons ?? []),
      ...(prof.armor ?? [])
    ];
    const proficiencies = profParts.join(", ") || "—";

    const cur = char.currency ?? {};
    const currency = ["pp", "gp", "ep", "sp", "cp"]
      .filter((k) => cur[k] > 0)
      .map((k) => `${cur[k]} ${k}`)
      .join(", ") || "0 gp";

    return {
      abilities,
      vitals: vitalsParts.join(" · ") || "—",
      saves,
      skills,
      proficiencies,
      currency
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);

    if (this.step === "import") {
      this.#bindImportListeners();
    } else {
      this.#bindWorkbenchListeners();
    }
  }

  #bindImportListeners() {
    const fileInput = this.element.querySelector('[data-role="json-file-input"]');
    if (fileInput) {
      fileInput.addEventListener("change", async (event) => {
        const file = event.currentTarget.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const result = validateCharacterJson(parsed);
          if (!result.valid) {
            this.validatedData = null;
            this.validationWarnings = [];
            this.fileError = result.errors.join(" ");
          } else {
            this.validatedData = result.data;
            this.validationWarnings = result.warnings;
            this.fileError = "";
          }
        } catch (err) {
          this.validatedData = null;
          this.validationWarnings = [];
          this.fileError = `${game.i18n.localize("JSON2FVTT.Import.ParseError")}: ${err.message}`;
        }
        this.render();
      });
    }

    const rulesSelect = this.element.querySelector('[data-role="rules-preference"]');
    if (rulesSelect) {
      rulesSelect.addEventListener("change", (event) => {
        this.rulesPreference = event.currentTarget.value;
      });
    }

    for (const cb of this.element.querySelectorAll('[data-role="pack-toggle"]')) {
      cb.addEventListener("change", (event) => {
        const packId = event.currentTarget.dataset.packId;
        if (event.currentTarget.checked) {
          this.excludedPacks.delete(packId);
        } else {
          this.excludedPacks.add(packId);
        }
        this.render();
      });
    }
  }

  #bindWorkbenchListeners() {
    const coveredToggle = this.element.querySelector('[data-role="toggle-covered"]');
    if (coveredToggle) {
      coveredToggle.addEventListener("change", (event) => {
        this.workbenchState.showCovered = event.currentTarget.checked;
        this.render();
      });
    }

    const modeSelect = this.element.querySelector('[data-role="import-mode"]');
    if (modeSelect) {
      modeSelect.addEventListener("change", (event) => {
        this.workbenchState.importMode = event.currentTarget.value;
      });
    }

    for (const cb of this.element.querySelectorAll('[data-role="row-include"]')) {
      cb.addEventListener("change", (event) => {
        setRowIncluded(
          this.workbenchState,
          event.currentTarget.dataset.rowId,
          event.currentTarget.checked
        );
        this.render();
      });
    }

    for (const sel of this.element.querySelectorAll('[data-role="row-candidate"]')) {
      sel.addEventListener("change", (event) => {
        setRowSelection(
          this.workbenchState,
          event.currentTarget.dataset.rowId,
          event.currentTarget.value
        );
        this.render();
      });
    }
  }

  static #onSelectPcPacks() {
    this.excludedPacks.clear();
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      if (pack.collection.toLowerCase().includes("monsterfeature")) {
        this.excludedPacks.add(pack.collection);
      }
    }
    this.render();
  }

  static #onSelectAllPacks() {
    this.excludedPacks.clear();
    this.render();
  }

  static async #onAnalyze() {
    if (!this.validatedData) return;

    // Persist DM choices if GM
    if (game.user.isGM) {
      await game.settings.set(MODULE_ID, "rulesPreference", this.rulesPreference);
      await game.settings.set(MODULE_ID, "excludedPacks", [...this.excludedPacks]);
    }

    ui.notifications.info(game.i18n.localize("JSON2FVTT.Notifications.Analyzing"));

    this.compendiumIndex = await buildCompendiumIndex({
      excludedPacks: [...this.excludedPacks],
      packPriority: game.settings.get(MODULE_ID, "packPriority") ?? []
    });

    const plan = await resolveCharacter(this.validatedData, this.compendiumIndex, {
      rulesPreference: this.rulesPreference
    });

    this.workbenchState = createWorkbenchState(plan);
    this.step = "workbench";
    await this.render({ force: true });
    this.setPosition({ height: "auto" });
  }

  static async #onBackToImport() {
    this.step = "import";
    await this.render({ force: true });
    this.setPosition({ height: "auto" });
  }

  static async #onPreviewItem(event, target) {
    const row = getRow(this.workbenchState, target.dataset.rowId);
    if (!row?.selectedUuid) return;
    const doc = await fromUuid(row.selectedUuid);
    doc?.sheet?.render(true);
  }

  static #onSearchCompendium(event, target) {
    const row = getRow(this.workbenchState, target.dataset.rowId);
    if (!row || !this.compendiumIndex) return;

    const searchApp = new CompendiumSearchApp({
      index: this.compendiumIndex,
      initialQuery: row.inputName,
      category: row.category,
      onSelect: (entry) => {
        assignManualCandidate(this.workbenchState, row.id, entry);
        this.render();
      }
    });
    searchApp.render(true);
  }

  static async #onReconstruct(event, target) {
    if (!this.workbenchState || !this.actor) return;
    const confirmed = buildConfirmedPlan(this.workbenchState);

    if (target) target.disabled = true;
    try {
      ui.notifications.info(
        game.i18n.format("JSON2FVTT.Notifications.Reconstructing", { name: this.actor.name })
      );

      const report = await reconstructActor(this.actor, confirmed);
      console.log(`${MODULE_ID} | Reconstruction complete:`, report);

      ui.notifications.info(
        game.i18n.format("JSON2FVTT.Notifications.ReconstructDone", {
          name: report.actorName,
          embed: report.embeddedCount,
          stub: report.stubCount,
          skip: report.skippedCount
        })
      );

      if (report.warnings.length > 0) {
        ui.notifications.warn(
          game.i18n.format("JSON2FVTT.Notifications.ReconstructWarnings", {
            count: report.warnings.length
          })
        );
      }

      await this.close();
      this.actor.sheet?.render(true);
    } catch (err) {
      console.error(`${MODULE_ID} | Reconstruction failed:`, err);
      ui.notifications.error(
        game.i18n.format("JSON2FVTT.Notifications.ReconstructFailed", { error: err.message })
      );
      if (target) target.disabled = false;
    }
  }
}
