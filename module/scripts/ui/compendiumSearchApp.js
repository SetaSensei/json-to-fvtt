import { normalizeName } from "../core/nameNormalizer.js";
import { fuzzySimilarity } from "../core/fuzzyMatch.js";
import { CATEGORY_ITEM_TYPES } from "../core/candidateResolver.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const SEARCH_TYPE_LABELS = {
  race: "Species",
  background: "Background",
  class: "Class",
  subclass: "Subclass",
  feat: "Feature / Feat",
  spell: "Spell",
  weapon: "Weapon",
  equipment: "Equipment",
  consumable: "Consumable",
  tool: "Tool",
  container: "Container",
  loot: "Loot"
};

/**
 * Compact Handlebars modal allowing the DM to manually search the indexed
 * Item compendiums and assign any document to a workbench row.
 */
export class CompendiumSearchApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["j2f-app", "j2f-search-app"],
    position: {
      width: 560,
      height: "auto"
    },
    window: {
      title: "JSON2FVTT.Search.Title",
      icon: "fa-solid fa-magnifying-glass",
      resizable: true
    },
    actions: {
      previewSearchResult: CompendiumSearchApp.#onPreview,
      pickSearchResult: CompendiumSearchApp.#onPick
    }
  };

  static PARTS = {
    search: {
      template: "modules/json-to-fvtt/templates/compendium-search.hbs"
    }
  };

  /**
   * @param {object} options
   * @param {import("../core/compendiumIndexer.js").CompendiumIndex} options.index
   * @param {string} [options.initialQuery]
   * @param {string} [options.category]
   * @param {(entry: object) => void} options.onSelect
   */
  constructor(options = {}) {
    super(options);
    this.index = options.index;
    this.query = options.initialQuery ?? "";
    this.category = options.category ?? "";
    const allowed = CATEGORY_ITEM_TYPES[this.category] ?? [];
    this.selectedType = allowed.length === 1 ? allowed[0] : "";
    this.onSelect = options.onSelect;
    this._debounceTimer = null;
  }

  async _prepareContext() {
    const typeChoices = Object.entries(SEARCH_TYPE_LABELS).map(([value, label]) => ({
      value,
      label,
      selected: value === this.selectedType
    }));

    const pool = this.selectedType
      ? this.index.getAllOfTypes([this.selectedType])
      : this.index.getAllOfTypes(Object.keys(SEARCH_TYPE_LABELS));

    const normQuery = normalizeName(this.query);
    let results;

    if (!normQuery) {
      results = pool.slice(0, 40);
    } else {
      const scored = [];
      for (const entry of pool) {
        if (entry.normalizedName === normQuery) {
          scored.push({ entry, score: 2.0 });
        } else if (entry.normalizedName.includes(normQuery)) {
          scored.push({ entry, score: 1.5 - (entry.normalizedName.length - normQuery.length) * 0.005 });
        } else {
          const sim = fuzzySimilarity(normQuery, entry.normalizedName);
          if (sim >= 0.45) {
            scored.push({ entry, score: sim });
          }
        }
      }
      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.entry.packPriority - b.entry.packPriority;
      });
      results = scored.slice(0, 50).map((s) => s.entry);
    }

    return {
      query: this.query,
      selectedType: this.selectedType,
      typeChoices,
      results
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const queryInput = this.element.querySelector('[data-role="search-query"]');
    if (queryInput) {
      queryInput.addEventListener("input", (event) => {
        this.query = event.currentTarget.value;
        clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => {
          this.render();
        }, 120);
      });
      // Preserve focus & cursor at end when re-rendered after typing
      queryInput.focus();
      const len = queryInput.value.length;
      queryInput.setSelectionRange(len, len);
    }

    const typeSelect = this.element.querySelector('[data-role="search-type"]');
    if (typeSelect) {
      typeSelect.addEventListener("change", (event) => {
        this.selectedType = event.currentTarget.value;
        this.render();
      });
    }
  }

  static async #onPreview(event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid);
    doc?.sheet?.render(true);
  }

  static async #onPick(event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const entry = this.index.getByUuid(uuid);
    if (entry && typeof this.onSelect === "function") {
      this.onSelect(entry);
    }
    await this.close();
  }
}
