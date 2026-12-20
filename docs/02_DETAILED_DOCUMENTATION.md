# Urban Heatwave Wildlife Stress Radar (Greater Sydney) — Detailed Documentation

**Document Type:** Full Technical, Geospatial, Data-Provenance & Impact Documentation  
**Prototype Status:** Complete MVP (`$0/month` static architecture)  
**Data Snapshot Captured:** `2026-12-20T02:15:05+00:00` (72h forecast window: `20–22 Dec 2026`, `Australia/Sydney`)  
**Coverage:** `35` Greater Sydney ABS ASGS2021 LGAs · `107,685` matched ALA occurrence records

---

## 1. Problem Statement & Ecological Context

Extreme heat events are intensifying across Greater Sydney, creating acute, unevenly distributed stress for urban native wildlife. Western Sydney and dense inner-west corridors frequently record lower tree canopy cover (`12.8%–20.5%`) and higher impervious surfaces (`56%–72%`), amplifying daytime radiant heat and reducing overnight cooling.

### 1.1 Why Standard Weather Apps Are Not Enough for Wildlife Triage
1. **No wildlife overlay:** A 38°C forecast carries very different rescue loads in a low-density edge LGA versus an inner-west LGA with thousands of urban possums or Campbelltown's dense koala population.
2. **No tree-canopy microclimate uplift:** Raw 2 m meteorological forecasts omit local shade loss, roof-cavity heat trapping, and urban heat-island warming.
3. **No overnight recovery signal:** Animals can survive an extreme afternoon spike if temperatures fall overnight, whereas consecutive warm nights (`>= 20°C` to `26°C+`) drive compounding dehydration and mortality.
4. **No sensitive-species privacy guardrail:** Publicly plotting raw wildlife coordinates exposes threatened species (e.g. Koalas, Grey-headed Flying-fox camps) to disturbance and poaching risk.

### 1.2 Target Species Vulnerability Matrix

| Species Key | Common Name | Scientific Name | Key Urban Heat-Stress Mechanism | Matched ALA Records (2020–present) |
| :--- | :--- | :--- | :--- | :---: |
| `ringtail_possum` | Common Ringtail Possum | *Pseudocheirus peregrinus* | High early heat mortality in exposed tree dreys, dense hedges, and uninsulated roof cavities. | **42,125** |
| `brushtail_possum` | Common Brushtail Possum | *Trichosurus vulpecula* | Daytime disorientation and dehydration around warm brick eaves, sheds, and sparse street trees. | **35,073** |
| `koala` | Koala | *Phascolarctos cinereus* | Prolonged thermal load during multi-day heatwaves in peri-urban corridors (heavily concentrated in Campbelltown & Hawkesbury). | **23,007** |
| `flying_fox` | Grey-headed Flying-fox | *Pteropus poliocephalus* | Mass heat-stress events at camps during >= 42°C extremes (complemented by WSU's specialist forecaster). | **7,480** |
| **Total** | | | **Greater Sydney bbox (35 LGAs)** | **107,685** |

---

## 2. Solution Architecture (`$0/month` Static-First Design)

The prototype eliminates servers, databases, and paid API keys entirely. A lightweight Python pipeline executes on a 6-hourly GitHub Actions schedule, writes three compact static files (`~160 KB` combined) into `web/public/data/`, and deploys a React + MapLibre GL JS app to GitHub Pages.

```mermaid
flowchart TD
    subgraph Sources["Keyless Public Open Data"]
        ABS["ABS ASGS2021 LGA Boundaries<br/>(ArcGIS REST FeatureServer)"]
        OM["Open-Meteo 72h Forecast<br/>(default best_match model)"]
        ALA["ALA Biocache API<br/>(cl10923 LGA facet, pageSize=0)"]
        CAN["NSW SEED-Compatible CSV<br/>(sydney_canopy_baseline.csv)"]
    end

    subgraph Pipeline["Python 3.12 Pipeline (pipeline/)"]
        RUN["run_pipeline.py<br/>(retry + cache fallback)"]
        SCORE_PY["scoring.py<br/>(55 / 30 / 15 model)"]
        SEED["ingest_seed_layer.py<br/>(optional GeoPackage drop-in)"]
    end

    subgraph Assets["Static Assets (web/public/data/, ~160 KB)"]
        GJ["lga_stress.geojson (102.9 KB)"]
        HP["hourly_profiles.json (52.5 KB)"]
        MD["metadata.json (4.6 KB)"]
    end

    subgraph Web["React + TypeScript + MapLibre App (web/)"]
        SCORE_TS["scoring.ts<br/>(exact mirror of scoring.py)"]
        UI["TopControlBar · WatchlistPanel<br/>SydneyMap · TriageDrawer · Modal"]
    end

    subgraph Auto["Automation ($0/month)"]
        GHA1["refresh.yml (cron every 6h)"]
        GHA2["deploy-pages.yml (GitHub Pages)"]
    end

    ABS --> RUN
    OM --> RUN
    ALA --> RUN
    CAN --> RUN
    SEED -.updates.-> CAN
    RUN --> SCORE_PY
    SCORE_PY --> GJ
    RUN --> HP
    RUN --> MD
    GJ --> SCORE_TS
    HP --> SCORE_TS
    MD --> UI
    SCORE_TS --> UI
    GHA1 --> RUN
    GHA1 -.triggers.-> GHA2
```

### 2.1 Repository Structure & File Sizes

| Path | Responsibility | Notes |
| :--- | :--- | :--- |
| `pipeline/run_pipeline.py` | Data fetching, LGA filtering, ALA facet aggregation, GeoJSON/JSON export | Runs end-to-end in `3.1s`; caches last good fetch in `pipeline/cache/`. |
| `pipeline/scoring.py` | Canonical deterministic 0–100 scoring engine | Tested for exact mathematical parity with `web/src/lib/scoring.ts`. |
| `pipeline/ingest_seed_layer.py` | Area-weighted NSW SEED GeoPackage/CSV converter | Projects to `EPSG:7856` (GDA2020 / MGA Zone 56) for exact intersection weighting. |
| `pipeline/data/sydney_canopy_baseline.csv` | Local canopy %, impervious %, UHI tier lookup | 39 NSW entries; cleanly covers all 35 active Greater Sydney LGAs. |
| `web/public/data/lga_stress.geojson` | Simplified LGA polygons + aggregated counts + live 72h scores | `102.9 KB` (well under `500 KB` budget); **no raw wildlife points**. |
| `web/public/data/hourly_profiles.json` | 72-hour arrays per LGA (`temp`, `apparent`, `RH`, `wind`) | `52.5 KB`; powers instant client-side horizon & simulator recomputation. |
| `web/public/data/metadata.json` | Refresh timestamp, source status, licences, governance notes | `4.6 KB`; rendered directly inside the Methodology Modal. |
| `web/src/lib/scoring.ts` | Client-side TypeScript mirror of `pipeline/scoring.py` | Recomputes all 35 LGAs live in `< 2 ms` on every toggle. |
| `web/src/lib/shiftBrief.ts` | Generates Slack/email-ready Markdown shift briefings | Summarises mode, window, tier counts, and Top 5 LGAs with triage cues. |
| `.github/workflows/refresh.yml` | Scheduled cron refresh (`0 */6 * * *`) | Commits refreshed static assets back to `main` if changed. |
| `.github/workflows/deploy-pages.yml` | Builds `web/dist` and deploys to GitHub Pages | Relative `base: "./"` works cleanly on project subpaths. |

---

## 3. Data Sources, Endpoints, Licences & Governance

Every source is keyless, open, and audited in `web/public/data/metadata.json`.

### 3.1 Complete Data Source Specification

| # | Dataset / Service | Exact Endpoint | Key Parameters Used | Licence | Pipeline Status |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **ABS ASGS Edition 3 LGA Boundaries** | `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/FeatureServer/1/query` | `where=state_name_2021='New South Wales'`, bbox `[150.50,-34.25,151.45,-33.35]`, `outFields=lga_code_2021,lga_name_2021,area_albers_sqkm`, `f=geojson`, `geometryPrecision=4`, `maxAllowableOffset=0.002` | CC BY 4.0 | Live (cached fallback) |
| 2 | **Open-Meteo 72h Forecast** | `https://api.open-meteo.com/v1/forecast` | Default `best_match` model (chunked batches of 25 centroids, **not** deprecated `bom_access_global`), `forecast_days=3`, `timezone=Australia/Sydney`, `hourly=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m` | CC BY 4.0 | Live (cached fallback) |
| 3 | **Atlas of Living Australia (ALA) Biocache** | `https://biocache-ws.ala.org.au/ws/occurrences/search` | `q=scientificName:"..."`, `fq=decimalLatitude:[-34.25 TO -33.35]`, `fq=decimalLongitude:[150.50 TO 151.45]`, `fq=year:[2020 TO *]`, `fq=geospatial_kosher:true`, `pageSize=0`, `facets=cl10923`, `flimit=100` | CC BY (per dataset via ALA) | Live (cached fallback) |
| 4 | **Urban Canopy & UHI Baseline** | Local file: `pipeline/data/sydney_canopy_baseline.csv` | Curated Greater Sydney LGA baseline (`canopy_pct`, `impervious_pct`, `heat_island_tier`, `subregion`), NSW SEED compatible | Local baseline estimate | Baseline lookup |
| 5 | **Map Basemaps** | `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json` & `positron-gl-style/style.json` | Keyless vector basemaps rendered in MapLibre GL JS (zero Mapbox token) | Carto / OSM ODbL | Live client tiles |

### 3.2 Key Engineering Findings During Live API Integration

| Issue Observed | Root Cause | Solution Implemented |
| :--- | :--- | :--- |
| ALA returned `503 Service Temporarily Unavailable` on `pageSize=1000` | ALA's API gateway rejects large `pageSize` requests (`>= 200`). | Primary path uses ALA's server-side `cl10923` LGA facet (`pageSize=0`) for **100% coverage** (`107,685` matched records) with zero raw points transferred. Fallback path paginates `pageSize=100` (capped at `1,000`) + Python `geopandas.sjoin`. |
| `Unincorporated NSW` appeared in bbox with a `37.0°C` outback peak | The statewide ABS polygon spans `93,208.92 km²` including Far West NSW & Lord Howe Island, so its centroid fell outside Sydney. | Filtered out `Unincorporated NSW` and distant edge LGA `Lithgow` (`4,512 km²`, 0 bbox sightings), keeping **35 authentic Greater Sydney & immediate fringe LGAs**. |
| Unmatched ALA facet counts (`113` of `107,798` total) | `Not supplied` (69) and `UNINCORPORATED` (44) represent records without a council boundary. | Explicitly logged by the pipeline (`99.90%` match rate across Greater Sydney LGAs). |

### 3.3 ALA Species Coverage & Concentration

![Atlas of Living Australia (ALA) Urban Wildlife Coverage — Greater Sydney](./assets/fig3_species_distribution.png)

*Northern Beaches records the highest overall sighting count (`21,226`: dominated by Brushtail and Ringtail Possums), while Campbelltown holds an extraordinary **15,655 Koala records** (`68%` of all Greater Sydney Koala records in the dataset). When coordinators select the **Koala** species filter during an extreme heatwave, Campbelltown immediately rises to **#1 (96.4 Critical)**.*

### 3.4 Sensitive Species Governance
- **Primary mode (zero coordinate transfer):** ALA server-side facet aggregation (`cl10923`, `pageSize=0`) ensures individual latitudes/longitudes for threatened species (Koalas, Grey-headed Flying-foxes) **never leave ALA servers**.
- **Fallback mode (in-memory discard):** If facet results are empty, paginated coordinates are joined in memory via `geopandas.sjoin(..., predicate="within")` and discarded (`del pts_gdf, joined, points`) before any file is written.
- **Automated audit:** Verified that `decimalLatitude`, `decimalLongitude`, and `occurrenceID` keys appear **zero times** across all files in `web/public/data/`.

---

## 4. Transparent Scoring Model Specification

No black-box machine learning is used. Every metric and sub-score is deterministic, auditable, and identically implemented in Python ([scoring.py](file:///Users/jeihaan/Environmental%20projects/pipeline/scoring.py)) and TypeScript ([scoring.ts](file:///Users/jeihaan/Environmental%20projects/web/src/lib/scoring.ts)).

### 4.1 Microclimate Uplift (`canopy_penalty_c`)

```text
if canopy_pct >= 35.0:  canopy_penalty_c = 0.0 °C
if canopy_pct <= 15.0:  canopy_penalty_c = 3.0 °C
else:                   canopy_penalty_c = 3.0 × (35.0 − canopy_pct) / 20.0  °C

effective_peak_c = peak_temp_c + canopy_penalty_c
```

![How Tree Canopy Shapes Heat Exposure](./assets/fig4_canopy_vs_microclimate.png)

*The scatter plot demonstrates how low-canopy Western Sydney LGAs (`Cumberland 12.8%`, `Bayside 13.5%`, `Penrith 14.1%`, `Fairfield 14.6%`, `Blacktown 15.2%`) incur the full `+3.0°C` urban heat-island penalty, pushing effective peak temperatures well above `44°C–46°C` during a simulated event. Meanwhile, leafy bushland LGAs (`Blue Mountains 68%`, `Wollondilly 58%`, `Hawkesbury 55%`) receive `0.0°C` canopy penalty.*

### 4.2 Composite 0–100 Risk Score Formula

$$\text{Risk Score} = 0.55 \times S_{\text{thermal}} + 0.30 \times S_{\text{exposure}} + 0.15 \times S_{\text{canopy\_deficit}}$$

Each component is normalised to `[0, 100]` before applying weights:

| Component | Weight | Exact Formula | Rationale |
| :--- | :---: | :--- | :--- |
| **Thermal Severity** ($S_{\text{thermal}}$) | **55%** | `clamp(peak_comp + duration_bonus + overnight_bonus + extreme_bonus, 0, 100)`<br/>• `peak_comp = clamp((effective_peak_c - 26) / 17 × 85, 0, 88)`<br/>• `duration_bonus = min(12, eff_hrs_38 × 1.5 + eff_hrs_42 × 2.5)`<br/>• `overnight_bonus = clamp((max_overnight_min_c - 20) / 6 × 12, 0, 12)`<br/>• `extreme_bonus = 6.0 if eff >= 42 else (3.0 if eff >= 38 else 0)` | Captures peak heat, duration above critical wildlife thresholds (`38°C`, `42°C`), and lack of overnight cooling recovery (`22:00–06:00` local time). Calibrated so a mild 26–30°C Sydney day does not trigger false `High`/`Critical` alerts. |
| **Wildlife Exposure** ($S_{\text{exposure}}$) | **30%** | `log1p(count / max(area_sqkm, 1)) / max_all_lgas(log1p(density)) × 100` | Log-normalised ALA occurrence density across the currently selected species filter; prevents massive counts in a few LGAs from collapsing all others to zero. |
| **Canopy Deficit** ($S_{\text{canopy\_deficit}}$) | **15%** | `clamp(100 - canopy_pct, 0, 100)` | Inverse of LGA urban tree canopy cover — reflects chronic lack of micro-refugia and shade. |

### 4.3 Alert Tiers

| Tier | Score Range | Operational Interpretation |
| :--- | :---: | :--- |
| **Low** | `0 – 34` | Normal conditions; routine standby and forecast monitoring. |
| **Elevated** | `35 – 59` | Early stress in low-canopy pockets (watch ringtail possums & fledglings). |
| **High** | `60 – 79` | Heat stress likely; confirm carer & afternoon triage capacity. |
| **Critical** | `80 – 100` | Severe mortality risk; pre-stage hydration, shaded crates & emergency triage immediately. |

### 4.4 Extreme Heatwave Simulator Logic
To ensure reviewers can stress-test the triage workflow even on mild weather days, the frontend computes:

```text
sim_offset_c = max(10.0, 43.0 − max_live_peak_temp_c)
```

On the `20–22 Dec 2026` snapshot (where live max air temp is `34.8°C` in Hawkesbury and `33.1°C` in Penrith), `sim_offset_c = +10.0°C`, pushing maximum air temperature to **`44.8°C`** (and Penrith's effective canopy-adjusted peak to **`46.1°C`**). The simulation banner always displays the exact offset applied.

![72-Hour Microclimate Temperature Profiles](./assets/fig5_72h_thermal_curve.png)

*Dotted lines show raw 2 m Open-Meteo air temperatures; solid lines add the LGA's canopy penalty. During the simulated event, **Penrith** spends prolonged afternoon windows above the **42°C Critical Mortality** line on Days 2 and 3, **Parramatta** crosses `42°C` on Day 3 (`44.4°C` eff.), while **Blue Mountains** peaks at `38.6°C` with overnight cooling recovery.*

---

## 5. Snapshot Data Results (`20–22 Dec 2026`, 72h Horizon, All Species)

![Greater Sydney Wildlife Heat-Stress Risk: Live vs. Extreme Heatwave Scenario](./assets/fig1_live_vs_simulated_map.png)

![Top 12 Highest-Risk LGAs — Score Decomposition](./assets/fig2_top10_score_breakdown.png)

### 5.1 Live vs. Simulated Tier Distribution

| Mode | Critical (80–100) | High (60–79) | Elevated (35–59) | Low (0–34) | Total LGAs |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Live 72h Forecast (`+0.0°C`)** | 0 | 0 | 28 | 7 | 35 |
| **Simulated Extreme Heatwave (`+10.0°C`)** | 15 | 18 | 2 | 0 | 35 |

### 5.2 Top 10 Priority LGAs — Live 72h Forecast vs. Simulated Extreme Heatwave

| Rank | Live 72h Forecast (Top 10) | Live Score / Tier | Air / Eff Peak | Canopy | Simulated Extreme Heatwave (Top 10) | Sim Score / Tier | Sim Air / Eff Peak | Hrs >= 38°C / >= 42°C (eff.) |
| :-: | :--- | :---: | :---: | :---: | :--- | :---: | :---: | :---: |
| 1 | Parramatta | 58.3 Elevated | 32.1° / 34.4°C | 19.6% | Waverley | 90.9 Critical | 37.1° / 39.7°C | 6h / 0h |
| 2 | Canada Bay | 57.4 Elevated | 30.4° / 32.6°C | 20.5% | Inner West | 90.6 Critical | 37.3° / 39.8°C | 8h / 0h |
| 3 | Burwood | 56.4 Elevated | 30.2° / 33.1°C | 15.8% | Canada Bay | 90.5 Critical | 40.4° / 42.6°C | 16h / 3h |
| 4 | Blacktown | 55.8 Elevated | 32.9° / 35.9°C | 15.2% | Ryde | 88.5 Critical | 39.5° / 40.9°C | 11h / 0h |
| 5 | Strathfield | 53.6 Elevated | 30.2° / 33.0°C | 16.4% | Sydney | 88.5 Critical | 37.1° / 39.5°C | 6h / 0h |
| 6 | Waverley | 53.4 Elevated | 27.1° / 29.7°C | 17.8% | Burwood | 88.3 Critical | 40.2° / 43.1°C | 17h / 4h |
| 7 | Cumberland | 53.2 Elevated | 31.5° / 34.5°C | 12.8% | Campbelltown | 87.8 Critical | 40.8° / 42.4°C | 13h / 3h |
| 8 | Campbelltown | 52.2 Elevated | 30.8° / 32.5°C | 24.0% | Parramatta | 86.6 Critical | 42.1° / 44.4°C | 17h / 6h |
| 9 | Canterbury-Bankstown | 51.9 Elevated | 30.5° / 33.3°C | 16.1% | North Sydney | 86.5 Critical | 36.8° / 38.5°C | 3h / 0h |
| 10 | Inner West | 51.8 Elevated | 27.3° / 29.8°C | 18.2% | Randwick | 85.9 Critical | 37.3° / 39.5°C | 7h / 0h |

### 5.3 Species-Filtered Stress Test Example (Simulated Extreme Heatwave + `Koala`)

| Rank | LGA | Sim Score | Tier | Koala Records (ALA) |
| :-: | :--- | :---: | :---: | :---: |
| 1 | **Campbelltown (NSW)** | **96.4** | Critical | **15,655** |
| 2 | **Blacktown** | **79.1** | High | **824** |
| 3 | **Liverpool** | **70.9** | High | **179** |

---

## 6. Verification & Quality Assurance Log

| Check | Command / Method | Result |
| :--- | :--- | :--- |
| **Live Geospatial Pipeline** | `pipeline/.venv/bin/python pipeline/run_pipeline.py` | **PASS** — `3.1s`, all 3 live APIs HTTP 200, 35 LGAs, 107,685 matched records. |
| **TypeScript + Vite Build** | `npm --prefix web run build` | **PASS** — `tsc` 0 errors, Vite built cleanly in `2.65s`. |
| **Preview HTTP Smoke Test** | `curl` against `http://127.0.0.1:4173/` & `/data/*` | **PASS** — HTTP `200` on `index.html`, GeoJSON, hourly profiles, metadata. |
| **Python ↔ TypeScript Parity** | Compared `scoring.py` vs. `scoring.ts` across all 35 LGAs | **PASS** — `max score diff: 0.1000` (single rounding boundary), **100% tier match**. |
| **Privacy Governance Audit** | Substring scan of all public files in `web/public/data/` | **PASS** — Zero occurrences of `decimalLatitude`, `decimalLongitude`, or `occurrenceID`. |
| **Automated Browser QA** | `browser` subagent via Chrome DevTools | **Pending user Chrome setting** — remote debugging not enabled on local Chrome (`DevToolsActivePort` absent). Manual inspection available at `http://127.0.0.1:4173/`. |

---

## 7. Cost Breakdown (`$0/month` Operational Profile)

| Component | Free Tier Used | Monthly Cost |
| :--- | :--- | :---: |
| ABS, Open-Meteo, ALA APIs | Keyless public open data tiers | **$0** |
| Data Refresh Compute | GitHub Actions (`~3–15s` × 4 runs/day ≈ `~30 min/month` vs. 2,000 min free) | **$0** |
| Frontend Hosting & CDN | GitHub Pages (static `~1.5 MB` app + `~160 KB` data) | **$0** |
| Vector Map Basemaps | Carto Dark Matter / Positron GL styles | **$0** |
| **Total** | | **$0 / month** |

---

## 8. Limitations, Upgrading Canopy Data & Future Roadmap

### 8.1 Current Prototype Limitations
- **Canopy baseline is curated:** `sydney_canopy_baseline.csv` holds LGA-level estimates designed as a drop-in placeholder until an official NSW SEED GeoPackage is loaded.
- **LGA-level spatial resolution:** Scores smooth out within-LGA variation (e.g. a shaded national park edge vs. an unshaded industrial estate inside the same LGA).
- **Citizen-science reporting bias:** ALA sightings reflect both true wildlife abundance and observer density (higher near populated inner suburbs & popular parks).
- **Decision-support only:** Does not replace WIRES dispatch protocols, NSW DCCEEW advisories, or veterinary triage.

### 8.2 Swapping in Official NSW SEED Urban Vegetation Cover
```bash
pipeline/.venv/bin/python pipeline/ingest_seed_layer.py \
  --input /path/to/NSW_SEED_Urban_Vegetation_Cover.gpkg \
  --canopy-col pc_veg_canopy \
  --output pipeline/data/sydney_canopy_baseline.csv
pipeline/.venv/bin/python pipeline/run_pipeline.py
```

### 8.3 High-Value Roadmap Next Steps
1. **Replace baseline CSV with official NSW SEED GeoPackage** (area-weighted SA1/LGA canopy & UHI rasters).
2. **Add SA2 sub-LGA resolution** inside high-risk Western Sydney LGAs (`Penrith`, `Blacktown`, `Parramatta`, `Liverpool`, `Campbelltown`) while keeping threatened-species privacy masking (`k`-anonymity / grid suppression).
3. **Integrate historical WIRES callout volume** (if partner data becomes available) to calibrate weights empirically against real rescue demand.
4. **Add automated SMS/email threshold alerts** via GitHub Actions when any LGA crosses `High (60)` or `Critical (80)` in the next 48 hours.
5. **Expand species list** (e.g. microbats, tawny frogmouths, rainbow lorikeets, echidnas) and add a **Wet-Bulb / Humidity-Adjusted Thermal Index** for flying-fox camp nights.

---

## 9. Credits, Licences & Specialist Benchmark Acknowledgement

- **Specialist Benchmark:** **Western Sydney University's Flying-Fox Heat Stress Forecaster** ([heatstress.flyingfoxes.info](https://heatstress.flyingfoxes.info)) is the specialist benchmark for flying-fox camps. This prototype explores extending heat-stress triage to broader urban wildlife and tree-canopy microclimates.
- **ABS ASGS Edition 3:** Australian Bureau of Statistics, CC BY 4.0.
- **Open-Meteo Weather API:** CC BY 4.0 (default `best_match` model).
- **Atlas of Living Australia (ALA):** CC BY (per-dataset attribution via [biocache.ala.org.au](https://biocache.ala.org.au/)).
- **Basemaps:** © CARTO, © OpenStreetMap contributors.
