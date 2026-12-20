# Urban Heatwave Wildlife Stress Radar — Executive Brief

> **In one sentence:** A free, live 72-hour map that shows Greater Sydney wildlife rescue teams **where heat-stressed animals are most likely to need help next** — before the afternoon heat hits.

| Key Fact | Value |
| :--- | :--- |
| **Coverage** | **35 Greater Sydney LGAs** (coastal suburbs to Western Sydney & Blue Mountains) |
| **Wildlife Data** | **107,685 real sightings** (2020–present) across 4 heat-vulnerable native species |
| **Forecast Window** | **Live 72-hour outlook**, updated automatically every 6 hours |
| **Running Cost** | **$0 / month** (free public data + GitHub Actions + GitHub Pages) |
| **Privacy & Safety** | **Zero exact locations published** for threatened species like Koalas |

---

## 1. The Problem

When a severe heatwave hits Greater Sydney, temperatures in built-up Western Sydney suburbs can run **3°C+ hotter** than leafy coastal or mountain areas. Native wildlife living in roofs, hedges, and sparse street trees overheat fast — especially **Common Ringtail Possums**, **Brushtail Possums**, **Koalas**, and **Grey-headed Flying-foxes**.

Today, rescue teams face three simple gaps:

| Challenge | What Happens Without Early Warning |
| :--- | :--- |
| **Reactive dispatch** | Volunteers learn about heat-stress hotspots only *after* emergency phone lines spike. |
| **Uneven heat & shade** | Standard weather forecasts show air temperature, missing low-canopy suburbs where heat traps wildlife. |
| **No single shared picture** | Weather, tree cover, and wildlife sightings live on separate websites with no triage ranking. |

---

## 2. What We Built

We built an **easy-to-read online radar map** that combines three live public data streams into one **0–100 Wildlife Heat-Stress Score** for every Greater Sydney council area (LGA):

```mermaid
flowchart LR
    A["Live Weather<br/>(Next 72 hours)"] --> D["Simple 0–100<br/>Risk Score"]
    B["Tree Canopy<br/>(Shade vs. Heat)"] --> D
    C["Wildlife Sightings<br/>(Grouped by LGA)"] --> D
    D --> E["Interactive Map<br/>+ Top 5 Watchlist<br/>+ One-Click Shift Brief"]
```

### Key Features for Rescue Coordinators

| Feature | How It Helps |
| :--- | :--- |
| **Colour-Coded Sydney Map** | Spot risk at a glance: Sage (**Low**) → Amber (**Elevated**) → Orange (**High**) → Crimson (**Critical**). |
| **Heatwave Simulator Button** | Test an extreme **+10°C / ~45°C peak** heatwave even on a mild day to rehearse triage plans. |
| **Species Filter Pills** | Switch between *All Species*, *Ringtail Possum*, *Brushtail Possum*, *Koala*, or *Grey-headed Flying-fox*. |
| **Top 5 Priority Watchlist** | Jump straight to the five highest-risk LGAs and see plain-English readiness cues. |
| **Copy Shift Brief** | Copies a ready-to-send Slack or email summary for volunteer shift handovers in one click. |

![Greater Sydney Wildlife Heat-Stress Risk: Live vs. Extreme Heatwave Scenario](./assets/fig1_live_vs_simulated_map.png)

*Left: Today's live 72-hour baseline (20–22 Dec 2026) shows **0 Critical, 0 High, 28 Elevated, 7 Low**. Right: Turning on the Extreme Heatwave Simulator (+10°C, 44.8°C peak) immediately highlights **15 Critical and 18 High** LGAs requiring early triage readiness.*

---

## 3. How to Read the Risk Score

Every council area gets a transparent score out of **100** (no black-box AI):
- **55%** — **Heat Severity** (peak effective temperature, hours ≥ 38°C / ≥ 42°C, and warm overnight lows)
- **30%** — **Wildlife Exposure** (concentration of recorded sightings per km²)
- **15%** — **Shade Deficit** (how little tree canopy cools the area)

| Tier | Score | Meaning for Wildlife Teams |
| :--- | :---: | :--- |
| **Low** | 0–34 | Normal conditions; routine standby. |
| **Elevated** | 35–59 | Early stress in low-canopy pockets; keep an eye on ringtail possums & fledglings. |
| **High** | 60–79 | Heat stress likely; confirm carer intake capacity and afternoon hydration kits. |
| **Critical** | 80–100 | Severe mortality risk; pre-stage fluids, shaded crates & emergency triage shifts now. |

![Top 12 Highest-Risk LGAs — Score Decomposition](./assets/fig2_top10_score_breakdown.png)

*Each bar shows exactly why an LGA ranks highly during a simulated extreme heatwave — separating raw heat from wildlife density and lack of tree canopy.*

---

## 4. What Is the Impact?

| Area | Expected Impact |
| :--- | :--- |
| **Earlier Action** | Gives coordinators up to **72 hours' lead time** to alert carers and pre-stage hydration gear before peak heat hits. |
| **Smarter Prioritisation** | Separates cool, leafy bushland (**Blue Mountains**: 68% canopy, stays *Elevated*) from hot, dense urban pockets (**Parramatta, Canada Bay, Burwood, Campbelltown**: *Critical*). |
| **Wildlife Protection** | Protects sensitive species — counts are grouped strictly by council area, so exact Koala or flying-fox camp coordinates are **never** shown on the map. |
| **Zero Ongoing Budget** | Runs forever at **$0/month** on open public data and free static hosting, making it realistic for volunteer-led rescues. |

> **Credit & Scope:** For specialist flying-fox camp alerts, **Western Sydney University's Flying-Fox Heat Stress Forecaster** ([heatstress.flyingfoxes.info](https://heatstress.flyingfoxes.info)) remains the gold-standard benchmark. This prototype explores extending heat-stress triage to broader urban wildlife and tree-canopy microclimates — it supports planning, and does not replace official WIRES, NSW DCCEEW, or veterinary protocols.
