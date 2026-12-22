# Changelog

All notable changes to **JSON to Foundry** (`json-to-fvtt`) will be documented in this file.

## [Unreleased]

### Added
- Foundry VTT v13/v14 + `dnd5e` v4+/v6+ module scaffold (`module/`).
- 4-tier compendium candidate resolver (Exact, Alias, Structural Variant, Fuzzy) with `2024`/`2014` rules preference, spell-level scoring, and `ItemGrant` advancement coverage detection.
- Two-step native Handlebars `ApplicationV2` DM Reconstruction Workbench with compendium pack filtering, candidate swapping, item sheet preview, and manual compendium search.
- Actor Builder supporting `merge` and `replace` modes, `dnd5e` v4–v6 abilities/saves/skills/expertise/tools/proficiencies/senses/movement/spell slots, weapon proficiency detection, pack container cleanup, and placeholder stub creation.
- English and French localizations.
- Node.js unit test suite covering resolver, workbench state, and Actor builder.
- GitHub Actions CI (`test.yml`) and automated Foundry release packaging (`release.yml`).
