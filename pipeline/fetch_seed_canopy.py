"""Fetch official NSW SEED Greater Sydney Region Tree Canopy 2024/25 LGA summary.

Downloads the small (~180 KB) official XLSX summary from NSW SEED CKAN:
  Dataset: Greater Sydney Region Tree Canopy 2024/25
  URL:     https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425
  Licence: CC BY-NC-ND 4.0

Parses the `2024-25 LGA` sheet using Python stdlib (`zipfile` + `xml.etree`)
so no extra Excel dependencies are needed. Normalises LGA names to match ABS
ASGS Edition 3 `lga_name_2021` values in `web/public/data/lga_stress.geojson`,
and writes `pipeline/data/sydney_canopy_baseline.csv` with full provenance.

Note on MUA vs. MUA+MRA rows:
  For Blue Mountains, Hawkesbury, and Wollondilly, the official workbook lists
  both `(MUA)` and `(MUA + MRA)*` rows because only a tiny fraction falls
  inside the Metropolitan Urban Area. This script uses `(MUA + MRA)*` for those
  three LGAs.

LGAs outside the 33-LGA Greater Sydney Region table (e.g. Central Coast (NSW),
Wollongong) retain their existing baseline estimate and are explicitly flagged
`source_status="baseline_estimate"`.
"""

from __future__ import annotations

import logging
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import pandas as pd
import requests

PIPELINE_DIR = Path(__file__).resolve().parent
CACHE_DIR = PIPELINE_DIR / ".cache"
CSV_PATH = PIPELINE_DIR / "data" / "sydney_canopy_baseline.csv"
GEOJSON_PATH = PIPELINE_DIR.parent / "web" / "public" / "data" / "lga_stress.geojson"

SEED_DATASET_TITLE = "Greater Sydney Region Tree Canopy 2024/25"
SEED_DATASET_URL = (
    "https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425"
)
SEED_XLSX_URL = (
    "https://datasets.seed.nsw.gov.au/dataset/74f9b9a6-cb11-4ec9-abc5-575cc7a05fa2/"
    "resource/e1c4a43a-34e2-41ce-ad54-ed7cf0e85b3f/download/"
    "seed_tree-canopy-summarised-by-lga-and-suburb-2022-and-2024.xlsx"
)
SEED_SHEET_NAME = "2024-25 LGA"
CACHE_XLSX = CACHE_DIR / "seed_tree_canopy_2022_2024.xlsx"

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

# Explicit mapping from normalised SEED Excel labels -> ABS ASGS2021 lga_name_2021
EXPLICIT_NAME_MAP = {
    "BAYSIDE": "Bayside (NSW)",
    "BLACKTOWN": "Blacktown",
    "BLUE MOUNTAINS (MUA + MRA)*": "Blue Mountains",
    "BURWOOD": "Burwood",
    "CAMDEN": "Camden",
    "CAMPBELLTOWN": "Campbelltown (NSW)",
    "CANADA BAY": "Canada Bay",
    "CANTERBURY-BANKSTOWN": "Canterbury-Bankstown",
    "CITY OF PARRAMATTA": "Parramatta",
    "CUMBERLAND": "Cumberland",
    "FAIRFIELD": "Fairfield",
    "GEORGES RIVER": "Georges River",
    "HAWKESBURY (MUA + MRA)*": "Hawkesbury",
    "HORNSBY": "Hornsby",
    "HUNTERS HILL": "Hunters Hill",
    "INNER WEST": "Inner West",
    "KU-RING-GAI": "Ku-ring-gai",
    "LANE COVE": "Lane Cove",
    "LIVERPOOL": "Liverpool",
    "MOSMAN": "Mosman",
    "NORTH SYDNEY": "North Sydney",
    "NORTHERN BEACHES": "Northern Beaches",
    "PENRITH": "Penrith",
    "RANDWICK": "Randwick",
    "RYDE": "Ryde",
    "STRATHFIELD": "Strathfield",
    "SUTHERLAND SHIRE": "Sutherland Shire",
    "SYDNEY": "Sydney",
    "THE HILLS SHIRE": "The Hills Shire",
    "WAVERLEY": "Waverley",
    "WILLOUGHBY": "Willoughby",
    "WOLLONDILLY (MUA + MRA)*": "Wollondilly",
    "WOOLLAHRA": "Woollahra",
}

# Rows explicitly skipped because we use the corresponding (MUA + MRA)* row
SKIP_LABELS = {
    "BLUE MOUNTAINS (MUA)",
    "HAWKESBURY (MUA)",
    "WOLLONDILLY (MUA)",
}

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("fetch_seed_canopy")


def _col_to_idx(cell_ref: str) -> int:
    m = re.match(r"([A-Z]+)", cell_ref)
    if not m:
        return 0
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def _read_sheet_rows(xlsx_path: Path, sheet_name: str) -> list[list[str]]:
    with zipfile.ZipFile(xlsx_path) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rid_to_target = {rel.attrib["Id"]: rel.attrib["Target"] for rel in rels}

        shared: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss.findall("m:si", NS):
                shared.append("".join(t.text or "" for t in si.findall(".//m:t", NS)))

        target = None
        for sheet in wb.findall(".//m:sheet", NS):
            if sheet.attrib.get("name") == sheet_name:
                rid = sheet.attrib.get(
                    "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
                )
                target = rid_to_target.get(rid)
                break
        if not target:
            raise ValueError(f"Sheet {sheet_name!r} not found in {xlsx_path}")

        norm_target = (
            target.lstrip("/")
            if target.startswith("xl/") or target.startswith("/xl/")
            else f"xl/{target.lstrip('/')}"
        )
        root = ET.fromstring(z.read(norm_target))

        rows: list[list[str]] = []
        for row in root.findall(".//m:sheetData/m:row", NS):
            vals: dict[int, str] = {}
            for cell in row.findall("m:c", NS):
                ci = _col_to_idx(cell.attrib.get("r", "A1"))
                ctype = cell.attrib.get("t", "")
                v_el = cell.find("m:v", NS)
                is_el = cell.find("m:is", NS)
                val = ""
                if ctype == "s" and v_el is not None and v_el.text is not None:
                    val = shared[int(v_el.text)]
                elif ctype == "inlineStr" and is_el is not None:
                    val = "".join(t.text or "" for t in is_el.findall(".//m:t", NS))
                elif v_el is not None and v_el.text is not None:
                    val = v_el.text
                vals[ci] = val
            if vals:
                max_c = max(vals)
                rows.append([vals.get(i, "") for i in range(max_c + 1)])
        return rows


def classify_uhi_tier(canopy_pct: float) -> str:
    if canopy_pct >= 35.0:
        return "Low"
    if canopy_pct >= 22.0:
        return "Moderate"
    if canopy_pct >= 17.0:
        return "High"
    return "Severe"


def download_seed_xlsx() -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    log.info("Downloading official NSW SEED 2024/25 LGA summary XLSX...")
    resp = requests.get(
        SEED_XLSX_URL,
        headers={"User-Agent": "SydneyWildlifeHeatStressRadar/0.1 (open-data-mvp)"},
        timeout=60,
    )
    resp.raise_for_status()
    CACHE_XLSX.write_bytes(resp.content)
    log.info("Saved %s (%.1f KB)", CACHE_XLSX, len(resp.content) / 1024)
    return CACHE_XLSX


def parse_official_canopy(xlsx_path: Path) -> dict[str, dict[str, Any]]:
    rows = _read_sheet_rows(xlsx_path, SEED_SHEET_NAME)
    header_idx = None
    for idx, row in enumerate(rows):
        joined = " ".join(str(c).lower() for c in row)
        if "lga reference" in joined and "2024/25 mua canopy %" in joined:
            header_idx = idx
            break
    if header_idx is None:
        raise ValueError(f"Could not locate header row in sheet {SEED_SHEET_NAME!r}")

    header = [str(c).strip() for c in rows[header_idx]]
    col_name = next(i for i, h in enumerate(header) if "lga reference" in h.lower())
    col_pct = next(i for i, h in enumerate(header) if "2024/25 mua canopy %" in h.lower())
    col_area_pct = next(
        (i for i, h in enumerate(header) if "lga area within mua (%)" in h.lower()),
        None,
    )

    records: dict[str, dict[str, Any]] = {}
    for row in rows[header_idx + 1 :]:
        if col_name >= len(row) or col_pct >= len(row):
            continue
        raw_label = str(row[col_name]).strip()
        if not raw_label or raw_label in SKIP_LABELS:
            continue
        raw_val = str(row[col_pct]).strip()
        if not raw_val or raw_val.upper() in {"N/A", "NA", "-"}:
            continue
        try:
            frac = float(raw_val)
        except ValueError:
            continue
        # Sheet stores decimal proportion (e.g. 0.1701 -> 17.0%)
        pct = round(frac * 100.0 if frac <= 1.0 else frac, 1)

        abs_name = EXPLICIT_NAME_MAP.get(raw_label.upper())
        if not abs_name:
            log.warning("Unmapped NSW SEED row label: %r (value=%.1f%%)", raw_label, pct)
            continue

        mua_share = None
        if col_area_pct is not None and col_area_pct < len(row):
            try:
                mua_share = round(float(row[col_area_pct]) * 100.0, 1)
            except ValueError:
                mua_share = None

        note = (
            f"Official NSW SEED 2024/25 ({raw_label.replace('*', '').strip()}"
            + (f"; {mua_share:.0f}% LGA area captured" if mua_share is not None else "")
            + ")"
        )
        records[abs_name] = {
            "canopy_pct": pct,
            "data_source": SEED_DATASET_TITLE,
            "source_url": SEED_DATASET_URL,
            "source_status": "official_seed",
            "source_note": note,
        }

    log.info("Parsed %d official NSW SEED 2024/25 LGA canopy records", len(records))
    return records


def main() -> int:
    existing_df = pd.read_csv(CSV_PATH)
    xlsx_path = download_seed_xlsx()
    official = parse_official_canopy(xlsx_path)

    updated_rows = []
    matched_official = 0
    kept_baseline = 0
    for row in existing_df.to_dict(orient="records"):
        lga_name = str(row["lga_name_2021"]).strip()
        if lga_name in official:
            off = official[lga_name]
            canopy_pct = float(off["canopy_pct"])
            updated_rows.append(
                {
                    "lga_name_2021": lga_name,
                    "canopy_pct": round(canopy_pct, 1),
                    "impervious_pct": row.get("impervious_pct", ""),
                    "heat_island_tier": classify_uhi_tier(canopy_pct),
                    "subregion": row.get("subregion", "Greater Sydney"),
                    "data_source": off["data_source"],
                    "source_url": off["source_url"],
                    "source_status": "official_seed",
                    "source_note": off["source_note"],
                }
            )
            matched_official += 1
        else:
            canopy_pct = float(row["canopy_pct"])
            updated_rows.append(
                {
                    "lga_name_2021": lga_name,
                    "canopy_pct": round(canopy_pct, 1),
                    "impervious_pct": row.get("impervious_pct", ""),
                    "heat_island_tier": str(row.get("heat_island_tier", classify_uhi_tier(canopy_pct))),
                    "subregion": row.get("subregion", "Greater Sydney Fringe"),
                    "data_source": "Baseline estimate (outside NSW SEED 2024/25 GSR summary)",
                    "source_url": SEED_DATASET_URL,
                    "source_status": "baseline_estimate",
                    "source_note": "Outside 33-LGA Greater Sydney 2024/25 summary; baseline estimate retained",
                }
            )
            kept_baseline += 1

    out_df = pd.DataFrame(updated_rows).sort_values("lga_name_2021")
    out_df.to_csv(CSV_PATH, index=False)
    log.info(
        "Updated %s: %d official NSW SEED 2024/25 LGAs, %d baseline estimate edge rows",
        CSV_PATH,
        matched_official,
        kept_baseline,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
