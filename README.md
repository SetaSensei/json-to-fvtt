# JSON to Foundry (`json-to-fvtt`)

Assisted D&D 5e (2024 / 5.5e) character reconstruction for **Foundry VTT (v13+)** and **`dnd5e` (v4+)** using your world's installed compendiums.

Instead of blindly creating bare stub items, **JSON to Foundry** scans your enabled Item compendiums, ranks candidate matches across rules editions (`2024` vs. `2014`), detects features covered by Species/Background/Class `ItemGrant` advancements, and opens a native Handlebars workbench where the DM can confirm, swap, preview, search, or stub items before writing to the Actor.

---

## Installation in Foundry VTT

1. Open Foundry VTT → **Add-on Modules** → **Install Module**.
2. Paste the manifest URL below into **Manifest URL** and click **Install**:
   ```text
   https://github.com/SetaSensei/json-to-fvtt/releases/latest/download/module.json
   ```
3. Enable **JSON to Foundry** in your `dnd5e` (v4+) world.
4. Open any Character Actor sheet and click **JSON Import** in the window header.

---

## Repository Layout

Only the contents of `module/` are packaged into Foundry VTT releases (`module.zip` + `module.json`). Supporting tools, tests, and fixtures stay in the repository:

```text
├── module/                  # Deployable Foundry VTT module (packaged in releases)
│   ├── module.json
│   ├── languages/           # EN & FR localization
│   ├── scripts/             # Core resolver, Actor builder, ApplicationV2 UI
│   ├── styles/              # Native Foundry layout & badge styles
│   └── templates/           # Handlebars (.hbs) templates
├── roll20_pdf_to_json.py    # Standalone Python CLI to extract Roll20 2024 PDFs -> JSON v1.0
├── test-data/               # Sample PDF & extracted JSON fixtures
├── tests/                   # Node.js unit tests (node --test)
└── ARCHITECTURE.md          # System design & architecture notes
```

---

## Generating Character JSON (Optional Roll20 PDF Extractor)

The Foundry module consumes any JSON matching `schemaVersion: "1.0"` (see [`test-data/Scare Kukra.json`](test-data/Scare%20Kukra.json) for a full example).

To extract a Roll20 D&D 5.5e (2024) exported PDF into that JSON format using the standalone Python CLI:

```bash
# Using uv (installs pypdf automatically)
uv run roll20_pdf_to_json.py "path/to/Character.pdf"

# Or with Python 3.10+ (requires: pip install pypdf)
python roll20_pdf_to_json.py "path/to/Character.pdf" -o "Character.json"
```

---

## Local Development & Testing

### Link into a Local Foundry VTT Instance (Windows PowerShell)

Create a directory junction pointing Foundry's `Data\modules\json-to-fvtt` to `module/`:

```powershell
New-Item -ItemType Junction -Path "<PATH_TO_FOUNDRY_DATA>\Data\modules\json-to-fvtt" -Target "<PATH_TO_REPO>\module"
```

### Run Unit Tests

Requires Node.js 20+:

```bash
node --test tests/*.test.mjs
```

---

## Creating a Release

Releases are automated via `.github/workflows/release.yml`. Pushing a semantic version tag (e.g., `v0.1.0`) will:

1. Run the Node.js unit test suite.
2. Stamp `version` and the release `download` URL into `module.json`.
3. Zip only the contents of `module/` into `module.zip`.
4. Publish a GitHub Release with `module.json` and `module.zip` attached.

```bash
git tag v0.1.0
git push origin v0.1.0
```

---

## License

MIT — see [LICENSE](LICENSE).
