# Urban Heatwave Wildlife Stress Radar (Greater Sydney)

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages%20(deploy%20pending)-amber)](https://<YOUR_GITHUB_USERNAME>.github.io/sydney-wildlife-heat-radar/)

> **Experimental open-data prototype** — not official emergency dispatch, BoM warnings, or WIRES advice. Risk weights are uncalibrated baseline heuristics designed to be calibrated against historical wildlife rescue call volumes.

A zero-backend-cost ($0/month) 72-hour decision-support prototype designed to help wildlife rescue teams (such as WIRES) identify which **Greater Sydney Local Government Areas (LGAs)** face elevated heat-stress rescue demand for urban native wildlife.

Powered by a reproducible static-first Python geospatial pipeline (`pipeline/`), a React + TypeScript + MapLibre GL JS radar dashboard (`web/`), and automated 6-hourly GitHub Actions refreshes.

---

## Architecture

```text
pipeline/
  run_pipeline.py                # Keyless data fetch, LGA aggregation, deterministic scoring
  scoring.py                     # Auditable 0–100 scoring model (mirrors web/src/lib/scoring.ts)
  ingest_seed_layer.py           # Helper to import official NSW SEED GeoPackage/CSV canopy layers
  requirements.txt
  data/
    sydney_canopy_baseline.csv   # NSW SEED-compatible LGA canopy & heat-island baseline lookup

web/
  public/data/                   # Generated static JSON/GeoJSON assets (~160 KB total)
    lga_stress.geojson
    hourly_profiles.json
    metadata.json
  src/
    lib/scoring.ts               # Exact TS mirror of pipeline/scoring.py for live simulator/filters
    lib/shiftBrief.ts            # Markdown shift brief generator for Slack/email handoffs
    components/
      TopControlBar.tsx          # Live/Simulation toggle, species filter pills, 24h/48h/72h tabs
      WatchlistPanel.tsx         # Ranked Top 5 LGAs, tier counts, Copy Shift Brief button
      SydneyMap.tsx              # MapLibre GL JS choropleth map (keyless Carto Dark/Light basemaps)
      TriageDrawer.tsx           # Right-hand LGA breakdown, Recharts 72h chart, species & ops cue
      MethodologyModal.tsx       # Data provenance, licences, sensitive-species note & WSU credit

.github/workflows/
  refresh.yml                    # Refreshes forecast data every 6 hours
  deploy-pages.yml               # Builds & deploys web/dist to GitHub Pages (free)
```

---

## Keyless Open Data Sources

Every data source is public and requires **no API keys**:

1. **ABS ASGS Edition 3 LGA Boundaries** (CC BY 4.0)
   - ArcGIS REST FeatureServer covering Greater Sydney (`xmin=150.50, ymin=-34.25, xmax=151.45, ymax=-33.35`), simplified to ~103 KB GeoJSON.
2. **Open-Meteo 72-Hour Weather Forecasts** (CC BY 4.0)
   - Uses the default `best_match` model (`forecast_days=3`, `timezone=Australia/Sydney`), fetching `temperature_2m`, `apparent_temperature`, `relative_humidity_2m`, and `wind_speed_10m` across all 35 LGA centroids.
3. **Atlas of Living Australia (ALA) Biocache API** (CC BY)
   - Queries 2020–present, `geospatial_kosher:true` records across 4 heat-vulnerable urban species:
     - *Pseudocheirus peregrinus* — Common Ringtail Possum
     - *Trichosurus vulpecula* — Common Brushtail Possum
     - *Phascolarctos cinereus* — Koala
     - *Pteropus poliocephalus* — Grey-headed Flying-fox
   - **Sensitive Species Governance:** Primary aggregation uses ALA's server-side LGA spatial facet (`cl10923`, `pageSize=0`) so **zero raw threatened-species coordinates are downloaded or written to public assets**. If a facet is unavailable, the pipeline falls back to a paginated Python `geopandas.sjoin` (`pageSize=100`, capped at 1,000) and discards raw point geometries immediately after aggregation.
4. **Urban Canopy & Heat-Island Modifier** (`pipeline/data/sydney_canopy_baseline.csv`)
   - **33 of 35 active LGAs** use official **NSW SEED — Greater Sydney Region Tree Canopy 2024/25** LGA statistics ([dataset page](https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425), licence `CC BY-NC-ND 4.0`), pulled directly by `pipeline/fetch_seed_canopy.py` from the official `2024-25 LGA` summary workbook (`seed_tree-canopy-summarised-by-lga-and-suburb-2022-and-2024.xlsx`).
   - Blue Mountains, Hawkesbury, and Wollondilly use the official `(MUA + MRA)*` totals; the 2 edge LGAs outside the 33-LGA Greater Sydney summary (`Central Coast (NSW)`, `Wollongong`) retain baseline estimates explicitly tagged `source_status="baseline_estimate"`.

### Specialist Benchmark Acknowledgement

**Western Sydney University's Flying-Fox Heat Stress Forecaster** ([heatstress.flyingfoxes.info](https://heatstress.flyingfoxes.info)) is the specialist benchmark for flying-fox camps. This prototype explores extending heat-stress triage to broader urban wildlife and tree-canopy microclimates.

---

## Scoring Methodology (Transparent & Deterministic)

No black-box ML is used. Both `pipeline/scoring.py` and `web/src/lib/scoring.ts` run the identical formula so reviewers can toggle **Live 72h Forecast**, **Simulate Extreme Heatwave (+10°C / 43°C Western Sydney Event)**, species filters, and time horizons (`24h` / `48h` / `72h`) live in the browser:

- **Canopy penalty (`canopy_penalty_c`):** `+0.0°C` if canopy ≥ 35%, linear ramp up to `+3.0°C` if canopy ≤ 15%.
- **Effective peak (`effective_peak_c`):** `peak_temp_c + canopy_penalty_c`.
- **Risk Score (0–100):**
  - **Thermal Severity (55%):** Driven by `effective_peak_c` (26°C → 0, 43°C → 85+), effective hours ≥ 38°C / ≥ 42°C, and highest overnight minimum temp (22:00–06:00, ≥ 20°C penalty).
  - **Wildlife Exposure (30%):** Log-normalised ALA occurrence density (`log1p(count / area_sqkm)`) across the selected species filter.
  - **Canopy / Shade Deficit (15%):** Inverse of canopy cover (`100 - canopy_pct`).

**Alert Tiers:**
- **Low (0–34):** Normal conditions
- **Elevated (35–59):** Early stress in low-canopy pockets (watch ringtail possums & fledglings)
- **High (60–79):** Heat stress likely (prepare carer & triage capacity)
- **Critical (80–100):** Severe mortality risk (pre-stage hydration & emergency triage)

---

## Local Setup

### 1. Run the Python data pipeline

Using `uv` (recommended) or standard `venv`:

```bash
uv venv --python 3.12 pipeline/.venv
uv pip install --python pipeline/.venv/bin/python -r pipeline/requirements.txt
pipeline/.venv/bin/python pipeline/run_pipeline.py
```

Outputs are written to `web/public/data/`:
- `lga_stress.geojson`
- `hourly_profiles.json`
- `metadata.json`

### 2. Run the React + MapLibre frontend

```bash
cd web
npm install
npm run dev
```

For a production build check:

```bash
npm run build
npm run preview
```

---

## Updating Official NSW SEED Canopy Data

To re-sync the 33-LGA official 2024/25 NSW SEED summary table directly via CKAN:

```bash
pipeline/.venv/bin/python pipeline/fetch_seed_canopy.py
pipeline/.venv/bin/python pipeline/run_pipeline.py
```

Or, to swap in a custom spatial GeoPackage (e.g. an updated *Urban Vegetation Cover* / *Urban Heat Island* release from [datasets.seed.nsw.gov.au](https://datasets.seed.nsw.gov.au/)):

```bash
pipeline/.venv/bin/python pipeline/ingest_seed_layer.py \
  --input /path/to/NSW_SEED_Urban_Vegetation_Cover.gpkg \
  --canopy-col pc_veg_canopy \
  --output pipeline/data/sydney_canopy_baseline.csv
```

3. Re-run `pipeline/.venv/bin/python pipeline/run_pipeline.py` to rebuild static web assets with the updated canopy percentages.

---

## Free Hosting on GitHub Pages ($0/month)

1. Push this repository to GitHub (default branch `main`).
2. In your GitHub repo settings: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Ensure **Settings → Actions → General → Workflow permissions** is set to **Read and write permissions** so `.github/workflows/refresh.yml` can commit refreshed forecast JSON every 6 hours.
4. Trigger both workflows once manually via the **Actions** tab (or push to `main`). `web/vite.config.ts` uses `base: "./"` so the app serves cleanly from `https://<username>.github.io/<repo-name>/`.
