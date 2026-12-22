# `proto-roll20-to-fvtt` — Proposed Architecture

> **Status:** Architecture Aligned — Ready for Phase 1  
> **Target Stack:** Foundry VTT v13+ · `dnd5e` System v4+ (D&D 2024 / 5.5e rules) · Standalone Python 3.10+ CLI (`roll20_pdf_to_json.py`, outside module)

---

## 1. Vision & Shift in Philosophy

`vttes-to-foundry` solved automated character migration from **Roll20 VTTES JSON** into Foundry VTT (`dnd5e` v2 / Foundry v10). Because VTTES exports contained full item descriptions, attack formulas, and spell definitions, `vttes-to-foundry` could fall back to synthesizing missing items automatically.

`proto-roll20-to-fvtt` targets **Roll20 2024 (D&D 5.5e) PDF character sheets**, parsed by [`roll20_pdf_to_json.py`](roll20_pdf_to_json.py) into a lean intermediate JSON (see [`test-data/Scare Kukra.json`](test-data/Scare%20Kukra.json)). Because a PDF export only carries **names and summary values** (not full mechanical rules), **Foundry compendiums become the single source of mechanical truth**.

Accordingly, we keep `vttes-to-foundry`'s core **compendium-first philosophy**, and evolve it from a *one-shot blind importer* into an **assisted, human-in-the-loop DM reconstruction workbench**:

1. **Discover & rank** candidate compendium documents across all available packs instead of stopping at the first exact hit.
2. **Surface ambiguity** (e.g., 2024 vs. 2014 rules duplicates, naming variations like `Hideous Laughter` vs. `Tasha's Hideous Laughter`, or `Magic Initiate - Cleric`) to the DM before mutating the Actor.
3. **Respect Foundry `dnd5e` v4+ Advancements** so Species, Background, and Class items don't collide with or duplicate already-granted features.

---

## 2. Reuse Analysis from `vttes-to-foundry`

| `vttes-to-foundry` Component | What It Does | Decision | How It Evolves in `proto-roll20-to-fvtt` |
| :--- | :--- | :--- | :--- |
| `scripts/module.js` (`addVTTESButton`, `FileReader`, `schemaIsValid`) | Injects header button on Actor sheet, opens file dialog, validates `schema_version` | **Adapt** | Use FVTT v13 `getHeaderControlsApplicationV2` hook (no jQuery / legacy `Dialog`); build UI with `foundry.applications.api.ApplicationV2` + `HandlebarsApplicationMixin`; validate `schemaVersion === "1.0"` & `source === "roll20-pdf-2024"`. |
| `ActorImporter.getCompendiumByType()` | Dynamically discovers `game.packs` containing items of a given `type` | **Reuse & Enhance** | Extend to pre-load lightweight indexes with extra fields (`type`, `img`, `system.source.rules`, `system.level`, `system.identifier`) and allow DM pack filtering & priority ordering. |
| `moduleLib.getNamesForSearch()` | Generates lowercase, parenthetical, and stripped search variants; tracks `hasFlavorName` | **Reuse & Enhance** | Evolve into a dedicated `NameNormalizer` supporting punctuation normalization, hyphen/parenthesis splitting (`Magic Initiate - Cleric`), and diacritic/apostrophe folding. |
| `options.correspondances` (in `PCActor.js`) | Maps known Roll20 → Foundry naming mismatches (`wooden shield → shield`, etc.) | **Reuse & Externalize** | Move into a standalone JSON/JS dictionary (`data/aliases.js`), grouped by category (spells, items, feats, proficiencies), easily extensible without touching resolver logic. |
| `ActorImporter.embedFromCompendiums()` | Looks up items in compendiums, clones `doc.toObject()`, applies `transformAction`, queues misses | **Evolve (Core)** | Split into two decoupled phases: **(1) Candidate Resolution** (pure lookup + scoring returning ranked candidates) and **(2) Actor Application** (cloning + applying DM-confirmed selections). |
| `ActorImporter.get*Proficiencies()` | Maps Roll20 proficiency strings to `CONFIG.DND5E` keys, splitting into `valid` + `custom` | **Adapt** | Update to `CONFIG.DND5E` global (dropping relative `../../../../systems/dnd5e/dnd5e.mjs` import) and `dnd5e` v4+ data paths (`system.tools`, `system.traits.weaponProf`, etc.). |
| `PCActor.updatePCActorSheet()` / `setClasses()` | Writes abilities, skills, vitals, currency, details, and embeds Class/Subclass items | **Adapt** | Update to `dnd5e` v4+ Actor schema; treat `Species` (`race`), `Background`, `Class`, and `Subclass` as first-class compendium items. |
| `NPCActor.js`, `journalLib.js`, `extractRepeatings()`, `spellLib.js` | Parses Roll20 VTTES repeating attributes & constructs full spells/NPCs from raw text | **Drop** | Not needed for Roll20 2024 PC PDF JSON (schema is already clean and structured; spells come from compendiums or minimal stubs). |

---

## 3. End-to-End System Architecture

```mermaid
flowchart TD
    A["Roll20 2024 PDF"] -->|"Standalone Python CLI (outside module)"| B["Intermediate JSON (schemaVersion 1.0)"]
    B --> C["JSON Validator & Normalizer"]
    D["Foundry game.packs"] --> E["Compendium Indexer & Cache"]

    C --> F["Candidate Resolution Engine"]
    E --> F

    F --> G["Resolution Plan (Matched / Ambiguous / Fuzzy / Missing / Covered)"]
    G --> H["DM Reconstruction Workbench (ApplicationV2)"]

    H -->|"DM confirms, swaps candidate, searches, or skips"| I["Actor Builder & Item Embedder"]
    I --> J["Foundry Actor Sheet (dnd5e v4+)"]
    I --> K["Import Audit Summary (Chat / Dialog)"]
```

### Architectural Boundaries (Separation of Concerns)

1. **Extraction Layer (Standalone External CLI)**  
   `roll20_pdf_to_json.py` stays outside the Foundry module and produces the `schemaVersion: "1.0"` JSON contract. The Foundry module only consumes this JSON file, keeping extraction and Foundry import cleanly decoupled.
2. **Compendium Indexing Layer (`CompendiumIndexer`)**  
   Reads `game.packs` once per import session, filters to `Item` packs (respecting DM selection/priority), and fetches enriched index entries (`name`, `type`, `img`, `system.source.rules`, `system.level`, `system.identifier`) without hydrating full documents until needed.
3. **Candidate Resolution Engine (`CandidateResolver`)**  
   Pure, deterministic matching & scoring engine (zero UI coupling, easy to unit-test with mock indexes). Takes the validated JSON + Compendium Index and produces a structured **`ResolutionPlan`**.
4. **DM Reconstruction Workbench (`ReconstructionApp` — `ApplicationV2`)**  
   Interactive review UI where the DM inspects the `ResolutionPlan`, resolves ambiguities, searches compendiums for missing items, toggles what to import, and triggers the build.
5. **Actor Builder (`ActorBuilder`)**  
   Executes the finalized `ResolutionPlan` against the target Foundry Actor: updates core `system` data, embeds confirmed compendium items with post-transforms (`levels`, `quantity`, `prepared`, `flavorName`), and optionally creates stub placeholders for unresolved entries.

---

## 4. The Compendium Candidate Resolver (Core Design)

This is the direct evolution of `vttes-to-foundry`'s `embedFromCompendiums` + `getNamesForSearch` + `correspondances`.

### 4.1 Pack Discovery & Priority

Rather than scanning `game.packs` in arbitrary registration order and breaking on the first hit:

1. **Pack Filtering**: Only consider `pack.documentName === "Item"` packs that are accessible to the user (plus user-configured inclusions/exclusions saved in `game.settings`).
2. **Pack Priority & Rules Preference**:
   - Default rules preference: **`2024`** (since the source is `roll20-pdf-2024`), configurable by the DM (`Prefer 2024` / `Prefer 2014` / `No Preference`).
   - Default pack tier ordering:
     1. User/World custom compendiums & DM-pinned priority packs
     2. Official / 2024 Rules packs (e.g., `dnd-players-handbook`, `dnd5e.content24`, SRD 5.2)
     3. Other module compendiums
     4. Legacy 2014 / SRD 5.1 packs (`dnd5e.spells`, `dnd5e.items`, etc.)

### 4.2 Multi-Tier Candidate Matching

For each entry in the JSON (e.g., `{ name: "Hideous Laughter", level: 1 }` or `{ name: "Magic Initiate - Cleric" }`), the resolver runs a **tiered matching cascade** across all packs matching the allowed Foundry `type`(s):

| Tier | Strategy | Example (from `Scare Kukra.json`) | Base Confidence |
| :--- | :--- | :--- | :--- |
| **1. Exact Normalized** | Lowercase, trim, collapse spaces, fold curly apostrophes (`’` → `'`) | `"Healing Word"` → `Healing Word` | `1.00` |
| **2. Alias / Correspondance** | Lookup in `data/aliases.js` (evolved from `vttes-to-foundry`'s `correspondances`) | `"Hideous Laughter"` → `"Tasha's Hideous Laughter"` | `0.95` |
| **3. Structural Variant** | Split parentheticals `(…)`, dash-subtypes `X - Y` → `X (Y)` or base `X`, strip `+1/+2/+3` | `"Magic Initiate - Cleric"` → `"Magic Initiate (Cleric)"` / `"Magic Initiate"` | `0.85` |
| **4. Fuzzy / Token Match** | Token overlap (Jaccard) + normalized Levenshtein distance (threshold ≥ `0.70`) | `"High Elf Lineage"` → `"Elven Lineage"` / `"High Elf"` | `0.70 – 0.84` |

### 4.3 Contextual Scoring Bonuses & Penalties

After gathering candidates (capped at top `N = 5` per entry):
- **Rules version match (`system.source.rules === "2024"`)**: `+0.10` boost (breaks ties cleanly between 2024 and 2014 packs).
- **Spell level match (`entry.level === candidate.system.level`)**: `+0.10` boost; mismatch incurs `-0.25` penalty.
- **Pack priority tie-breaker**: Higher-priority pack wins ties.

### 4.4 Resolution States

Each JSON entry is assigned one of five states in the `ResolutionPlan`:

- **`matched`** — Top candidate ≥ `0.95` and clearly ahead of runner-up (or same-name 2024 version cleanly outranks 2014). *Auto-selected; DM can still override.*
- **`ambiguous`** — Multiple strong candidates with close scores (e.g., two different packs or variants). *Highlighted for DM selection.*
- **`fuzzy`** — Only Tier 3/4 candidates found (`0.70 – 0.94`). *Pre-filled as suggestion, flagged for DM confirmation.*
- **`covered`** — Feature/trait/feat is expected to be granted by an already-matched Class, Species, or Background item (see Section 5). *Unchecked by default to prevent duplicates, with a toggle to force-embed.*
- **`missing`** — No candidate above threshold. *DM can click "Search Compendiums", "Create Stub", or "Skip".*

---

## 5. Handling D&D 5e 2024 Advancements & Deduplication

In `Scare Kukra.json`, the sheet lists:
- **Species**: `Elf` **and** species traits: `Darkvision`, `Elven Lineage`, `Fey Ancestry`, `High Elf Lineage`, `Keen Senses`, `Trance`
- **Background**: `Acolyte` **and** origin feat: `Magic Initiate - Cleric`
- **Class**: `Bard 1` **and** class features: `Bardic Inspiration`, `Spellcasting`

In Foundry `dnd5e` v4+, embedding the `Elf`, `Acolyte`, and `Bard` items from a 2024 compendium can trigger or contain **ItemGrant Advancements** that already reference those exact child features.

### Proposed Strategy (Two-Layer Guardrail)

1. **Static Pre-Check during Resolution**:  
   When `Species`, `Background`, or `Class` resolves to a compendium document, inspect its `system.advancement` array (`type === "ItemGrant"`). Any feature/feat in the JSON whose name matches a granted item UUID's index name is marked **`covered`** (collapsed/unchecked by default, still visible so the DM sees it was accounted for).
2. **Import Mode Choice for the DM**:
   - **Direct Reconstruction (Recommended default)**: Embeds confirmed items directly via `actor.createEmbeddedDocuments("Item", ...)` (bypassing interactive Advancement popups so the DM isn't hit with 10 sequential dialogs) and sets exact abilities, HP, skills, and proficiencies from the JSON.
   - **Guided Advancement (Optional)**: Embeds only Core Identity items (`Species`, `Background`, `Class`) via `dnd5e`'s advancement flow, then embeds remaining Equipment & Spells.

---

## 6. JSON-to-Foundry `dnd5e` v4+ Mapping Matrix

Based on `test-data/Scare Kukra.json`:

| JSON Section | Foundry Target | Allowed Compendium `Item.type` | Post-Transform / Notes |
| :--- | :--- | :--- | :--- |
| `meta.name`, `alignment`, `xp`, `notes.backstory` | `actor.name`, `system.details.*` | *(Actor field)* | Direct update; backstory → `system.details.biography.value` |
| `meta.size` | `system.traits.size` | *(Actor field)* | Map `Medium → med`, etc. (reused from `moduleLib.getSizeCode`) |
| `meta.species` | Embedded Item | `race` | Inspect advancements for `species` traits deduplication |
| `meta.background` | Embedded Item | `background` | Inspect advancements for origin `feat` deduplication |
| `classes[]` | Embedded Item(s) | `class`, `subclass` | Set `system.levels = cls.level`; match subclass if non-empty |
| `abilities` | `system.abilities.<ab>.value` | *(Actor field)* | Set base scores (`str`..`cha`); saves via `proficient: 1` from `proficiencies.saves` |
| `vitals` | `system.attributes.*` | *(Actor field)* | `hp.value`, `hp.max`, `hp.temp`, `movement.walk`, `senses.darkvision` (AC & passive perception are derived in Foundry; show comparison diff in UI!) |
| `defenses` | `system.traits.dr/dv/di/ci` | *(Actor field)* | Map known keys (`sleep` → `ci` / custom) |
| `proficiencies` | `system.skills`, `system.tools`, `system.traits.*` | *(Actor field)* | Reuse `vttes-to-foundry`'s `valid` + `custom` split against `CONFIG.DND5E` |
| `features[]` | Embedded Item(s) | `feat` | Filtered/tagged via Advancement pre-check; preserve `source` |
| `feats[]` | Embedded Item(s) | `feat` | Handle `Magic Initiate - Cleric` structural variant |
| `spells.list[]` | Embedded Item(s) | `spell` | Filter/score by `level`; set `system.preparation.prepared = true` |
| `spells.ability`, `slots` | `system.attributes.spellcasting`, `system.spells` | *(Actor field)* | `spellcasting` ability; slot overrides only if needed |
| `items[]` | Embedded Item(s) | `weapon`, `equipment`, `consumable`, `tool`, `container`, `loot` | Set `system.quantity`; auto-detect weapon proficiency against actor's `weaponProf` |
| `currency` | `system.currency` | *(Actor field)* | Direct map (`cp`, `sp`, `ep`, `gp`, `pp`) |

---

## 7. DM Reconstruction Workbench UI (`HandlebarsApplicationMixin(ApplicationV2)`)

Yes — a dedicated Foundry UI window is central to the assisted workflow. It is built entirely with **Handlebars (`.hbs`) templates** using Foundry v13's `HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2)`, and stays aligned with `vttes-to-foundry`'s **native Foundry look-and-feel** (standard `.form-group`, `<fieldset>`, `<select>`, and Foundry v13 CSS variables/theme support rather than a custom visual theme, with only minimal layout/badge styles in `styles/workbench.css`).

Instead of a single blind "Import" button, the DM gets a clean two-step workflow launched from the Actor sheet header:

### Step 1 — Load & Configure
- **Drop / Select JSON file** (validates `schemaVersion` and shows character preview: *Scare Kukra — Level 1 Elf Bard (Acolyte)*).
- **Compendium Scope**: Checkbox list of Item compendiums with drag/priority order (persisted in `game.settings`) + **Rules Preference** (`2024` / `2014` / `Any`).
- **"Analyze & Find Candidates"** button → runs `CompendiumIndexer` + `CandidateResolver`.

### Step 2 — Review & Reconstruct Workbench
A tabbed or collapsible-section review view showing every extracted item alongside its resolution status:

- **Top Summary Bar**: `18 Matched · 2 Ambiguous · 1 Fuzzy · 1 Missing · 6 Covered by Advancements`
- **Sections**:
  1. **Identity & Classes** (`Species`, `Background`, `Classes/Subclasses`)
  2. **Features & Feats** (with a toggle *"Show features covered by Class/Species"*)
  3. **Spells** (grouped by level, showing Cantrips, Level 1, etc.)
  4. **Equipment & Currency**
  5. **Stats, Skills & Proficiencies** (compact summary + diff notice for derived values like AC/HP)
- **Per-Row Controls**:
  - Include/Skip checkbox
  - Status badge (`Exact`, `Ambiguous`, `Fuzzy`, `Covered`, `Missing`)
  - Candidate selector dropdown showing: `[Icon] Candidate Name — Pack Label [2024]`
  - Quick **"Preview"** button (opens the compendium item sheet read-only)
  - Quick **"Search"** button (fuzzy search across all packs if the DM wants a different item)
  - **"Create Stub"** option for genuinely homebrew/missing items
- **Footer Actions**:
  - Import mode selector (`Merge into Actor` vs. `Replace existing items`)
  - **"Reconstruct Character"** button → executes `ActorBuilder` and displays an audit summary of applied/skipped/stubbed items.

---

## 8. Proposed Module Directory Structure

```text
proto-roll20-to-fvtt/
├── ARCHITECTURE.md                  # This document
├── roll20_pdf_to_json.py            # Standalone Roll20 2024 PDF -> JSON CLI (kept outside module)
├── test-data/                       # Sample Roll20 PDF & extracted JSON fixtures
│   ├── Scare Kukra.pdf
│   └── Scare Kukra.json
└── module/                          # Dedicated Foundry VTT v13+ module subfolder
    ├── module.json                  # FVTT v13+ manifest (compatibility.minimum: "13", dnd5e v4+)
    ├── languages/
    │   ├── en.json
    │   └── fr.json
    ├── styles/
    │   └── workbench.css
    ├── templates/
    │   ├── import-dialog.hbs        # Step 1: File picker & pack config
    │   └── workbench.hbs            # Step 2: Candidate review & reconstruction UI
    └── scripts/
        ├── module.js                # v13 hooks (getHeaderControlsApplicationV2), settings registration
        ├── data/
        │   └── aliases.js           # Roll20 -> Foundry correspondance tables (by category)
        ├── core/
        │   ├── schemaValidator.js   # Validates schemaVersion 1.0 JSON
        │   ├── nameNormalizer.js    # Evolved getNamesForSearch (variants, flavor names)
        │   ├── compendiumIndexer.js # Scans game.packs & caches enriched Item indexes
        │   ├── candidateResolver.js # Multi-tier matching, scoring & advancement pre-check
        │   └── fuzzyMatch.js        # Lightweight Levenshtein / token-overlap scorer
        ├── builder/
        │   ├── actorBuilder.js      # Orchestrates Actor update + Item embedding
        │   ├── statsMapper.js       # Abilities, skills, vitals, senses, defenses, proficiencies
        │   ├── itemTransformer.js   # Post-clone transforms (levels, qty, prepared, flavorName)
        │   └── stubFactory.js       # Minimal fallback Item creation when DM chooses "Stub"
        └── ui/
            └── reconstructionApp.js # ApplicationV2 Workbench UI + Compendium quick-search
```

### Foundry VTT v13+ Specific Conventions
- **No deprecated v1/jQuery UI APIs**: Use `foundry.applications.api.ApplicationV2` + `HandlebarsApplicationMixin` and native DOM (`this.element.querySelector(...)`).
- **Sheet integration**: Register the workbench entry point via `getHeaderControlsApplicationV2` on `dnd5e` Character Actor sheets (no brittle DOM injection into `.close`).
- **Template rendering**: Use `foundry.applications.handlebars.renderTemplate` (or `PARTS` in `HandlebarsApplicationMixin`).
- **Manifest**: `compatibility.minimum: "13"`, `relationships.systems: [{ id: "dnd5e", type: "system", compatibility: { minimum: "4.0.0" } }]`.

---

## 9. Observations & Recommendations for `roll20_pdf_to_json.py`

During analysis of [`roll20_pdf_to_json.py`](roll20_pdf_to_json.py) and [`test-data/Scare Kukra.json`](test-data/Scare%20Kukra.json), a few small gaps were spotted that will matter for higher-level or varied characters:

1. **Armor Proficiencies (`proficiencies.armor`)**: Currently always `[]` (line 318). Adding extraction for `LIGHT`, `MEDIUM`, `HEAVY`, `SHIELDS` checkboxes/labels on page 1/3 will complete proficiency mapping.
2. **Spell Slots (`spells.slots`)**: Currently only parses level 1 slots (`Expended 1 (\d+)` on line 224). Extending to levels `1–9` will support higher-level casters.
3. **Multiclassing (`classes[]`)**: Currently parses a single `CLASS` line; multiclass sheets (e.g., `Bard 3 / Rogue 2`) should split into multiple entries in `classes[]`.
4. **Equipment Quantities & Equipped State**: Items like `"Dagger (2)"` or `"Rations (10)"` currently default to `quantity: 1`. Parsing trailing `(N)` or `xN` in Python (or in `nameNormalizer.js`) avoids polluting item names during compendium lookup.
5. **Tools vs. Equipment Overlap**: Musical instruments (`Lute`, `Shawm`, `Horn`) appear in `proficiencies.tools` — `statsMapper.js` should map these cleanly to `system.tools` keys in `dnd5e` v4+.

*(None of these block building the Foundry module — `Scare Kukra.json` is already rich enough to build and test the entire architecture end-to-end.)*

---

## 10. Recommended Implementation Roadmap

| Phase | Scope | Deliverable |
| :--- | :--- | :--- |
| **Phase 1 — Foundation & Resolver** | Scaffold `module.json`, `schemaValidator`, `nameNormalizer`, `aliases.js`, `compendiumIndexer`, and `candidateResolver`. | Pure JS resolver tested against `Scare Kukra.json` (can even be unit-tested in Node with mock compendium indexes). |
| **Phase 2 — DM Workbench UI** | Build `ReconstructionApp` (`ApplicationV2`) with file upload, pack priority settings, grouped candidate review, and manual compendium search. | Interactive Foundry UI displaying ranked candidates for `Scare Kukra.json`. |
| **Phase 3 — Actor Reconstruction** | Implement `actorBuilder`, `statsMapper`, `itemTransformer`, `stubFactory`, and Advancement deduplication. | End-to-end reconstruction of a playable `Scare Kukra` actor in Foundry `dnd5e` v4+. |
| **Phase 4 — Hardening & Extensions** | Expand `aliases.js`, refine `roll20_pdf_to_json.py` (higher-level sheets, multiclass, armor profs), and improve edge-case handling. | Production-ready module supporting levels 1–20. |
