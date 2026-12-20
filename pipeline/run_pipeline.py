"""Urban Heatwave Wildlife Stress Radar (Greater Sydney) — Data Pipeline.

Fetches keyless open public datasets:
  1. ABS ASGS Edition 3 LGA Boundaries (ArcGIS REST FeatureServer)
  2. Open-Meteo 72-hour hourly weather forecasts (default best_match model)
  3. Atlas of Living Australia (ALA) Biocache occurrences for 4 target species
  4. Local NSW SEED-compatible canopy/heat-island baseline CSV

Governance:
  - Raw wildlife occurrence coordinates are used ONLY in-memory for the spatial
    join into LGA polygons and are IMMEDIATELY discarded before writing public
    web assets.

Outputs (written to `web/public/data/`):
  - lga_stress.geojson
  - hourly_profiles.json
  - metadata.json
"""

from __future__ import annotations

import json
import logging
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
import requests
from shapely.geometry import Point

from scoring import (
    SPECIES_KEYS,
    SPECIES_LABELS,
    WEIGHTS,
    score_all_lgas,
)

# ---------------------------------------------------------------------------
# Paths & Constants
# ---------------------------------------------------------------------------
PIPELINE_DIR = Path(__file__).resolve().parent
ROOT_DIR = PIPELINE_DIR.parent
CACHE_DIR = PIPELINE_DIR / "cache"
CANOPY_CSV = PIPELINE_DIR / "data" / "sydney_canopy_baseline.csv"
WEB_DATA_DIR = ROOT_DIR / "web" / "public" / "data"

BBOX = {
    "xmin": 150.50,
    "ymin": -34.25,
    "xmax": 151.45,
    "ymax": -33.35,
}

ABS_LGA_URL = (
    "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/FeatureServer/1/query"
)
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
ALA_SEARCH_URL = "https://biocache-ws.ala.org.au/ws/occurrences/search"

TARGET_SPECIES = [
    ("ringtail_possum", "Pseudocheirus peregrinus", "Common Ringtail Possum"),
    ("brushtail_possum", "Trichosurus vulpecula", "Common Brushtail Possum"),
    ("koala", "Phascolarctos cinereus", "Koala"),
    ("flying_fox", "Pteropus poliocephalus", "Grey-headed Flying-fox"),
]

USER_AGENT = "SydneyWildlifeHeatStressRadar/0.1 (keyless-open-data-mvp)"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("pipeline")


# ---------------------------------------------------------------------------
# HTTP & Caching Helpers
# ---------------------------------------------------------------------------
def http_get_json(
    url: str,
    params: dict[str, Any],
    timeout: int = 45,
    retries: int = 3,
    backoff_s: float = 2.0,
) -> Any:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(url, params=params, headers=headers, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            last_err = exc
            log.warning(
                "GET %s failed (attempt %d/%d): %s",
                url,
                attempt,
                retries,
                exc,
            )
            if attempt < retries:
                time.sleep(backoff_s * attempt)
    assert last_err is not None
    raise last_err


def save_cache(name: str, payload: Any) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / name
    with path.open("w", encoding="utf-8") as f:
        json.dump(payload, f)


def load_cache(name: str) -> Any | None:
    path = CACHE_DIR / name
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------------------
# 1. ABS ASGS2021 LGA Boundaries
# ---------------------------------------------------------------------------
def fetch_lga_boundaries() -> tuple[gpd.GeoDataFrame, dict[str, Any]]:
    cache_name = "abs_lgas.geojson"
    params = {
        "where": "state_name_2021='New South Wales'",
        "geometry": f"{BBOX['xmin']},{BBOX['ymin']},{BBOX['xmax']},{BBOX['ymax']}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "lga_code_2021,lga_name_2021,area_albers_sqkm",
        "f": "geojson",
        "geometryPrecision": "4",
        "maxAllowableOffset": "0.002",
    }

    source_status = {"source": "ABS ASGS2021 LGA", "status": "live", "cached": False}
    try:
        log.info("Fetching ABS ASGS2021 Greater Sydney LGA boundaries...")
        data = http_get_json(ABS_LGA_URL, params=params, timeout=60)
        features = data.get("features", [])
        if not features:
            raise ValueError("ABS returned 0 LGA features")
        save_cache(cache_name, data)
    except Exception as exc:
        cached = load_cache(cache_name)
        if not cached:
            raise RuntimeError(f"ABS fetch failed and no cache exists: {exc}") from exc
        log.warning("Using cached ABS LGA boundaries (%s)", exc)
        data = cached
        source_status["status"] = "cached_fallback"
        source_status["cached"] = True
        source_status["error"] = str(exc)

    gdf = gpd.GeoDataFrame.from_features(data["features"], crs="EPSG:4326")
    # Clean types and drop any empty geometries
    gdf = gdf[gdf.geometry.notna() & ~gdf.geometry.is_empty].copy()
    gdf["lga_code_2021"] = gdf["lga_code_2021"].astype(str)
    gdf["lga_name_2021"] = gdf["lga_name_2021"].astype(str).str.strip()
    gdf["area_albers_sqkm"] = pd.to_numeric(
        gdf["area_albers_sqkm"], errors="coerce"
    ).fillna(10.0)

    # Exclude statewide "Unincorporated NSW" (outback centroid) and distant edge LGAs
    excluded_lgas = {"Unincorporated NSW", "Lithgow"}
    gdf = gdf[~gdf["lga_name_2021"].isin(excluded_lgas)].copy()

    # Deduplicate if ArcGIS returned multipart duplicates
    if gdf["lga_code_2021"].duplicated().any():
        gdf = gdf.dissolve(
            by="lga_code_2021",
            aggfunc={"lga_name_2021": "first", "area_albers_sqkm": "first"},
            as_index=False,
        )

    # Compute centroids in Australian Albers (EPSG:3577) for geometric accuracy
    centroids_albers = gdf.to_crs("EPSG:3577").geometry.centroid.to_crs("EPSG:4326")
    gdf["centroid_lat"] = centroids_albers.y.round(4)
    gdf["centroid_lng"] = centroids_albers.x.round(4)

    # Store bounding box for frontend fly-to zoom
    bounds = gdf.geometry.bounds
    gdf["bbox"] = [
        [round(float(r.minx), 4), round(float(r.miny), 4), round(float(r.maxx), 4), round(float(r.maxy), 4)]
        for r in bounds.itertuples()
    ]

    gdf = gdf.sort_values("lga_name_2021").reset_index(drop=True)
    log.info("Loaded %d LGA polygons covering Greater Sydney bbox", len(gdf))
    return gdf, source_status


# ---------------------------------------------------------------------------
# 2. Open-Meteo 72-Hour Forecasts (best_match default)
# ---------------------------------------------------------------------------
def fetch_open_meteo_forecasts(
    gdf: gpd.GeoDataFrame,
    chunk_size: int = 25,
) -> tuple[list[str], dict[str, dict[str, list[float]]], dict[str, Any]]:
    cache_name = "open_meteo_72h.json"
    source_status = {
        "source": "Open-Meteo (best_match)",
        "status": "live",
        "cached": False,
        "model": "best_match",
        "timezone": "Australia/Sydney",
    }

    try:
        log.info(
            "Fetching Open-Meteo 72h forecasts for %d LGA centroids (chunk_size=%d)...",
            len(gdf),
            chunk_size,
        )
        all_times: list[str] = []
        profiles: dict[str, dict[str, list[float]]] = {}

        rows = list(gdf[["lga_code_2021", "centroid_lat", "centroid_lng"]].itertuples(index=False))
        for start in range(0, len(rows), chunk_size):
            chunk = rows[start : start + chunk_size]
            lats = ",".join(f"{r.centroid_lat:.4f}" for r in chunk)
            lngs = ",".join(f"{r.centroid_lng:.4f}" for r in chunk)
            params = {
                "latitude": lats,
                "longitude": lngs,
                "forecast_days": 3,
                "timezone": "Australia/Sydney",
                "hourly": "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m",
            }
            payload = http_get_json(OPEN_METEO_URL, params=params, timeout=45)
            # Single coordinate returns dict; multiple returns list of dicts
            items = payload if isinstance(payload, list) else [payload]
            if len(items) != len(chunk):
                raise ValueError(
                    f"Open-Meteo returned {len(items)} series for {len(chunk)} centroids"
                )
            for r, item in zip(chunk, items):
                hourly = item.get("hourly", {})
                times = hourly.get("time", [])
                if not all_times:
                    all_times = times
                elif len(times) < len(all_times):
                    all_times = times
                profiles[r.lga_code_2021] = {
                    "temperature_2m": [
                        round(float(v), 1) if v is not None else 0.0
                        for v in hourly.get("temperature_2m", [])
                    ],
                    "apparent_temperature": [
                        round(float(v), 1) if v is not None else 0.0
                        for v in hourly.get("apparent_temperature", [])
                    ],
                    "relative_humidity_2m": [
                        round(float(v), 0) if v is not None else 0.0
                        for v in hourly.get("relative_humidity_2m", [])
                    ],
                    "wind_speed_10m": [
                        round(float(v), 1) if v is not None else 0.0
                        for v in hourly.get("wind_speed_10m", [])
                    ],
                }

        save_cache(cache_name, {"times": all_times, "profiles": profiles})
        log.info(
            "Fetched %d hourly timesteps across %d LGAs from Open-Meteo",
            len(all_times),
            len(profiles),
        )
        return all_times, profiles, source_status
    except Exception as exc:
        cached = load_cache(cache_name)
        if not cached:
            raise RuntimeError(f"Open-Meteo fetch failed and no cache exists: {exc}") from exc
        log.warning("Using cached Open-Meteo forecasts (%s)", exc)
        source_status["status"] = "cached_fallback"
        source_status["cached"] = True
        source_status["error"] = str(exc)
        return cached["times"], cached["profiles"], source_status


# ---------------------------------------------------------------------------
# 3. ALA Biocache Occurrences (Aggregated to LGA, zero raw coords retained)
# ---------------------------------------------------------------------------
def _normalise_lga_key(name: str) -> str:
    """Normalise ABS and ALA council names to a shared comparison key."""
    import re

    s = name.lower().strip()
    s = re.sub(r"\(nsw\)", "", s)
    # Remove common NSW council prefixes/suffixes
    s = re.sub(r"^the\s+", "", s)
    s = re.sub(r"^council of the city of\s+", "", s)
    s = re.sub(r"^city of\s+", "", s)
    s = re.sub(r"^municipality of\s+", "", s)
    s = re.sub(r"^shire of\s+", "", s)
    s = re.sub(r"\s+(city|municipal|shire)?\s*council$", "", s)
    s = re.sub(r"\s+shire$", "", s)
    s = re.sub(r"\s+municipality$", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _fetch_ala_page_and_sjoin(
    lgas_join: gpd.GeoDataFrame,
    scientific_name: str,
    max_records: int = 1000,
    page_size: int = 100,
) -> tuple[dict[str, int], int, int]:
    """Fallback path: paginate ALA occurrences (<=100/page due to API gateway limit),
    spatially join in Python via GeoPandas, and immediately discard raw coordinates.
    """
    points: list[Point] = []
    total_in_bbox = 0
    for start_idx in range(0, max_records, page_size):
        params = [
            ("q", f'scientificName:"{scientific_name}"'),
            ("fq", f"decimalLatitude:[{BBOX['ymin']} TO {BBOX['ymax']}]"),
            ("fq", f"decimalLongitude:[{BBOX['xmin']} TO {BBOX['xmax']}]"),
            ("fq", "year:[2020 TO *]"),
            ("fq", "geospatial_kosher:true"),
            ("pageSize", str(page_size)),
            ("startIndex", str(start_idx)),
            ("fl", "scientificName,vernacularName,decimalLatitude,decimalLongitude,year"),
        ]
        resp = requests.get(
            ALA_SEARCH_URL,
            params=params,
            headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            timeout=45,
        )
        resp.raise_for_status()
        payload = resp.json()
        if start_idx == 0:
            total_in_bbox = int(payload.get("totalRecords", 0))
        occs = payload.get("occurrences", [])
        if not occs:
            break
        for occ in occs:
            lat = occ.get("decimalLatitude")
            lng = occ.get("decimalLongitude")
            if lat is not None and lng is not None:
                points.append(Point(float(lng), float(lat)))
        if start_idx + page_size >= total_in_bbox:
            break
        time.sleep(0.15)

    out_counts: dict[str, int] = {}
    if points:
        pts_gdf = gpd.GeoDataFrame(geometry=points, crs="EPSG:4326")
        joined = gpd.sjoin(pts_gdf, lgas_join, how="inner", predicate="within")
        for lga_code, cnt in joined["lga_code_2021"].value_counts().items():
            out_counts[str(lga_code)] = int(cnt)
        del pts_gdf, joined
    fetched = len(points)
    del points
    return out_counts, total_in_bbox, fetched


def fetch_and_aggregate_ala(
    gdf: gpd.GeoDataFrame,
) -> tuple[dict[str, dict[str, int]], dict[str, Any]]:
    cache_name = "ala_aggregated_counts.json"
    source_status: dict[str, Any] = {
        "source": "Atlas of Living Australia Biocache",
        "status": "live",
        "cached": False,
        "year_filter": "2020-present",
        "aggregation_method": "ALA server-side LGA spatial facet (cl10923, pageSize=0) — zero raw coordinates downloaded",
        "species_summary": {},
        "raw_coordinates_retained": False,
    }

    lgas_join = gdf[["lga_code_2021", "geometry"]].copy()
    counts_by_lga: dict[str, dict[str, int]] = {
        code: {key: 0 for key in SPECIES_KEYS} for code in gdf["lga_code_2021"]
    }

    # Build lookup from normalised ABS LGA name -> lga_code_2021
    norm_to_code: dict[str, str] = {}
    for row in gdf[["lga_code_2021", "lga_name_2021"]].itertuples(index=False):
        norm_to_code[_normalise_lga_key(row.lga_name_2021)] = str(row.lga_code_2021)

    try:
        for key, scientific_name, common_name in TARGET_SPECIES:
            log.info("Fetching ALA LGA-aggregated occurrences for %s (%s)...", common_name, scientific_name)
            # Primary: complete LGA aggregation via ALA cl10923 spatial facet (privacy-preserving!)
            params = [
                ("q", f'scientificName:"{scientific_name}"'),
                ("fq", f"decimalLatitude:[{BBOX['ymin']} TO {BBOX['ymax']}]"),
                ("fq", f"decimalLongitude:[{BBOX['xmin']} TO {BBOX['xmax']}]"),
                ("fq", "year:[2020 TO *]"),
                ("fq", "geospatial_kosher:true"),
                ("pageSize", "0"),
                ("facets", "cl10923"),
                ("flimit", "100"),
            ]
            resp = None
            for attempt in range(1, 4):
                try:
                    resp = requests.get(
                        ALA_SEARCH_URL,
                        params=params,
                        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                        timeout=45,
                    )
                    resp.raise_for_status()
                    break
                except Exception as exc:
                    log.warning(
                        "ALA facet fetch failed for %s (attempt %d/3): %s",
                        scientific_name,
                        attempt,
                        exc,
                    )
                    if attempt == 3:
                        raise
                    time.sleep(2.0 * attempt)
            assert resp is not None
            payload = resp.json()
            total_in_bbox = int(payload.get("totalRecords", 0))
            facet_results = payload.get("facetResults", [])
            field_result = facet_results[0].get("fieldResult", []) if facet_results else []

            matched_count = 0
            unmatched_labels: list[str] = []
            if field_result:
                for item in field_result:
                    raw_label = str(item.get("label", ""))
                    cnt = int(item.get("count", 0))
                    nkey = _normalise_lga_key(raw_label)
                    code = norm_to_code.get(nkey)
                    if code:
                        counts_by_lga[code][key] += cnt
                        matched_count += cnt
                    else:
                        # Common alias fallback (e.g. "The Hills Shire Council" -> "hills")
                        matched_alias = next(
                            (c for k, c in norm_to_code.items() if k in nkey or nkey in k),
                            None,
                        )
                        if matched_alias:
                            counts_by_lga[matched_alias][key] += cnt
                            matched_count += cnt
                        else:
                            unmatched_labels.append(f"{raw_label} ({cnt})")
                method_note = (
                    f"Complete ALA LGA facet (cl10923, 2020–present). Zero raw coordinates transferred."
                )
                if unmatched_labels:
                    log.warning("  Unmatched ALA facet labels for %s: %s", key, unmatched_labels)
                    method_note += f" Unmatched edge labels: {len(unmatched_labels)}."
                sampled = total_in_bbox
            else:
                # Fallback to paginated spatial join (pageSize=100, capped at 1,000)
                log.warning("ALA facet empty for %s; falling back to paginated spatial join", key)
                joined_counts, total_in_bbox, sampled = _fetch_ala_page_and_sjoin(
                    lgas_join, scientific_name
                )
                for code, cnt in joined_counts.items():
                    counts_by_lga[code][key] = cnt
                    matched_count += cnt
                method_note = (
                    "Paginated Python spatial join (pageSize=100, capped at 1,000 records); "
                    "raw coordinates discarded immediately after join."
                )

            source_status["species_summary"][key] = {
                "scientific_name": scientific_name,
                "common_name": common_name,
                "total_records_in_bbox": total_in_bbox,
                "sampled_records": sampled,
                "matched_to_lgas": matched_count,
                "note": method_note,
            }
            log.info(
                "  %s: total_in_bbox=%d, matched_to_lgas=%d (raw coords never written)",
                common_name,
                total_in_bbox,
                matched_count,
            )

        save_cache(
            cache_name,
            {
                "counts_by_lga": counts_by_lga,
                "species_summary": source_status["species_summary"],
            },
        )
        return counts_by_lga, source_status
    except Exception as exc:
        cached = load_cache(cache_name)
        if not cached:
            raise RuntimeError(f"ALA fetch failed and no cache exists: {exc}") from exc
        log.warning("Using cached aggregated ALA counts (%s)", exc)
        source_status["status"] = "cached_fallback"
        source_status["cached"] = True
        source_status["error"] = str(exc)
        source_status["species_summary"] = cached.get("species_summary", {})
        return cached["counts_by_lga"], source_status


# ---------------------------------------------------------------------------
# 4. Canopy & Heat-Island Baseline Lookup
# ---------------------------------------------------------------------------
def load_canopy_baseline() -> dict[str, dict[str, Any]]:
    df = pd.read_csv(CANOPY_CSV)
    lookup: dict[str, dict[str, Any]] = {}
    for row in df.to_dict(orient="records"):
        key = str(row["lga_name_2021"]).strip().lower()
        lookup[key] = {
            "canopy_pct": float(row["canopy_pct"]),
            "impervious_pct": (
                int(row["impervious_pct"]) if pd.notna(row.get("impervious_pct")) else None
            ),
            "heat_island_tier": str(row.get("heat_island_tier", "Moderate")),
            "subregion": str(row.get("subregion", "Greater Sydney")),
            "data_source": str(
                row.get("data_source", "Baseline estimate (NSW SEED compatible)")
            ),
            "source_url": str(
                row.get(
                    "source_url",
                    "https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425",
                )
            ),
            "source_status": str(row.get("source_status", "baseline_estimate")),
            "canopy_source": str(row.get("source_note", "Baseline CSV")),
        }
    return lookup


def match_canopy(name: str, lookup: dict[str, dict[str, Any]]) -> dict[str, Any]:
    norm = name.strip().lower()
    if norm in lookup:
        return lookup[norm]
    # Try stripping "(NSW)" suffix if ABS/SEED naming varies
    stripped = norm.replace("(nsw)", "").strip()
    for k, val in lookup.items():
        if k.replace("(nsw)", "").strip() == stripped:
            return val
    log.warning("No canopy baseline entry for '%s'; using regional default (25%%)", name)
    return {
        "canopy_pct": 25.0,
        "impervious_pct": 45,
        "heat_island_tier": "Moderate",
        "subregion": "Sydney Surrounds",
        "data_source": "Regional default fallback",
        "source_url": "https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425",
        "source_status": "baseline_estimate",
        "canopy_source": "Regional default fallback (update sydney_canopy_baseline.csv)",
    }


# ---------------------------------------------------------------------------
# 5. Build & Write Static Assets
# ---------------------------------------------------------------------------
def round_geometry_coords(geom_dict: dict[str, Any], precision: int = 4) -> dict[str, Any]:
    def _round(obj: Any) -> Any:
        if isinstance(obj, list):
            if obj and isinstance(obj[0], (int, float)):
                return [round(float(x), precision) for x in obj]
            return [_round(x) for x in obj]
        return obj

    return {"type": geom_dict["type"], "coordinates": _round(geom_dict["coordinates"])}


def main() -> int:
    start_ts = time.time()
    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)

    gdf, abs_status = fetch_lga_boundaries()
    times, profiles, meteo_status = fetch_open_meteo_forecasts(gdf)
    counts_by_lga, ala_status = fetch_and_aggregate_ala(gdf)
    canopy_lookup = load_canopy_baseline()

    # Build lightweight LGA attribute records for scoring
    lga_records: list[dict[str, Any]] = []
    for row in gdf.itertuples(index=False):
        code = row.lga_code_2021
        name = row.lga_name_2021
        canopy_info = match_canopy(name, canopy_lookup)
        sp_counts = counts_by_lga.get(code, {k: 0 for k in SPECIES_KEYS})
        lga_records.append(
            {
                "lga_code_2021": code,
                "lga_name_2021": name,
                "area_albers_sqkm": round(float(row.area_albers_sqkm), 2),
                "centroid_lat": float(row.centroid_lat),
                "centroid_lng": float(row.centroid_lng),
                "bbox": row.bbox,
                "canopy_pct": round(canopy_info["canopy_pct"], 1),
                "impervious_pct": canopy_info["impervious_pct"],
                "heat_island_tier": canopy_info["heat_island_tier"],
                "subregion": canopy_info["subregion"],
                "canopy_data_source": canopy_info["data_source"],
                "canopy_source_url": canopy_info["source_url"],
                "canopy_source_status": canopy_info["source_status"],
                "canopy_source": canopy_info["canopy_source"],
                "species_counts": sp_counts,
                "total_sightings": sum(sp_counts.values()),
            }
        )

    # Precompute baseline 72h scores (All Species, Live Forecast)
    scored_72h = score_all_lgas(
        lgas=lga_records,
        hourly_profiles=profiles,
        times=times,
        horizon_hours=72,
        species_filter="all",
        temp_offset_c=0.0,
    )

    # Build compact GeoJSON FeatureCollection (NO raw wildlife coordinates!)
    features = []
    for idx, (rec, score_rec) in enumerate(zip(lga_records, scored_72h)):
        geom_json = round_geometry_coords(gdf.geometry.iloc[idx].__geo_interface__, precision=4)
        props = {
            "lga_code_2021": rec["lga_code_2021"],
            "lga_name_2021": rec["lga_name_2021"],
            "area_albers_sqkm": rec["area_albers_sqkm"],
            "centroid_lat": rec["centroid_lat"],
            "centroid_lng": rec["centroid_lng"],
            "bbox": rec["bbox"],
            "canopy_pct": rec["canopy_pct"],
            "impervious_pct": rec["impervious_pct"],
            "heat_island_tier": rec["heat_island_tier"],
            "subregion": rec["subregion"],
            "canopy_source_status": rec["canopy_source_status"],
            "species_counts": rec["species_counts"],
            "total_sightings": rec["total_sightings"],
            **score_rec,
        }
        features.append({"type": "Feature", "geometry": geom_json, "properties": props})

    geojson_out = {
        "type": "FeatureCollection",
        "features": features,
    }
    geojson_path = WEB_DATA_DIR / "lga_stress.geojson"
    with geojson_path.open("w", encoding="utf-8") as f:
        json.dump(geojson_out, f, separators=(",", ":"))

    # Write compact hourly_profiles.json
    hourly_out = {
        "timezone": "Australia/Sydney",
        "times": times,
        "profiles": profiles,
    }
    hourly_path = WEB_DATA_DIR / "hourly_profiles.json"
    with hourly_path.open("w", encoding="utf-8") as f:
        json.dump(hourly_out, f, separators=(",", ":"))

    # Write metadata.json
    tier_counts = {"Critical": 0, "High": 0, "Elevated": 0, "Low": 0}
    for s in scored_72h:
        tier_counts[s["risk_tier"]] = tier_counts.get(s["risk_tier"], 0) + 1

    now_utc = datetime.now(timezone.utc).isoformat(timespec="seconds")
    total_matched = sum(rec["total_sightings"] for rec in lga_records)
    official_canopy_lgas = [
        rec for rec in lga_records if rec["canopy_source_status"] == "official_seed"
    ]
    canopy_official_count = len(official_canopy_lgas)
    canopy_total_count = len(lga_records)
    canopy_source_title = (
        official_canopy_lgas[0]["canopy_data_source"]
        if official_canopy_lgas
        else "Baseline estimate (NSW SEED compatible)"
    )
    canopy_source_url = (
        official_canopy_lgas[0]["canopy_source_url"]
        if official_canopy_lgas
        else "https://datasets.seed.nsw.gov.au/dataset/greater-sydney-region-tree-canopy-202425"
    )
    canopy_fallback_names = [
        rec["lga_name_2021"]
        for rec in lga_records
        if rec["canopy_source_status"] != "official_seed"
    ]
    metadata_out = {
        "app_name": "Urban Heatwave Wildlife Stress Radar (Greater Sydney)",
        "generated_at_utc": now_utc,
        "forecast_start_local": times[0] if times else None,
        "forecast_end_local": times[-1] if times else None,
        "forecast_hours": len(times),
        "lga_count": len(features),
        "total_matched_sightings": total_matched,
        "tier_counts_live_72h": tier_counts,
        "canopy_source_title": canopy_source_title,
        "canopy_source_url": canopy_source_url,
        "canopy_official_lga_count": canopy_official_count,
        "canopy_total_lga_count": canopy_total_count,
        "canopy_fallback_lgas": canopy_fallback_names,
        "bbox": BBOX,
        "scoring_model": {
            "weights": WEIGHTS,
            "calibration_note": (
                "Uncalibrated baseline heuristic weights — designed to be calibrated against "
                "historical wildlife rescue call volumes when partner data becomes available."
            ),
            "species_labels": SPECIES_LABELS,
            "canopy_penalty_rule": "+0.0°C at canopy >= 35%, linear ramp up to +3.0°C at canopy <= 15%",
            "tier_thresholds": {
                "Low": "0–34",
                "Elevated": "35–59",
                "High": "60–79",
                "Critical": "80–100",
            },
        },
        "sources": {
            "abs": abs_status,
            "open_meteo": meteo_status,
            "ala": ala_status,
            "canopy": {
                "source": f"NSW SEED — {canopy_source_title}",
                "file": "pipeline/data/sydney_canopy_baseline.csv",
                "status": "official_seed" if canopy_official_count > 0 else "baseline_estimate",
                "url": canopy_source_url,
                "official_lga_count": canopy_official_count,
                "total_lga_count": canopy_total_count,
                "fallback_lgas": canopy_fallback_names,
                "ingest_helper": "pipeline/fetch_seed_canopy.py",
            },
        },
        "licences": [
            {
                "name": "ABS ASGS Edition 3 LGA Boundaries",
                "licence": "CC BY 4.0",
                "url": "https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
            },
            {
                "name": "Open-Meteo Weather Forecast API (best_match)",
                "licence": "CC BY 4.0",
                "url": "https://open-meteo.com/",
            },
            {
                "name": "Atlas of Living Australia (ALA) Biocache API",
                "licence": "CC BY (per-dataset attribution via ALA)",
                "url": "https://biocache.ala.org.au/",
            },
            {
                "name": f"NSW SEED — {canopy_source_title}",
                "licence": "CC BY-NC-ND 4.0",
                "url": canopy_source_url,
            },
        ],
        "governance": {
            "sensitive_species_rule": (
                "All wildlife occurrences (including threatened Koala and Grey-headed Flying-fox records) "
                "are spatially joined to ABS LGA polygons inside the Python pipeline. Raw point coordinates "
                "are discarded immediately and never written to public web assets."
            ),
            "benchmark_acknowledgement": (
                "Western Sydney University's Flying-Fox Heat Stress Forecaster (heatstress.flyingfoxes.info) "
                "is the specialist benchmark for flying-fox camps. This prototype explores extending heat-stress "
                "triage to broader urban wildlife and tree-canopy microclimates."
            ),
        },
        "pipeline_runtime_s": round(time.time() - start_ts, 2),
    }
    meta_path = WEB_DATA_DIR / "metadata.json"
    with meta_path.open("w", encoding="utf-8") as f:
        json.dump(metadata_out, f, indent=2)

    geojson_kb = geojson_path.stat().st_size / 1024
    hourly_kb = hourly_path.stat().st_size / 1024
    meta_kb = meta_path.stat().st_size / 1024
    log.info(
        "Wrote outputs in %.1fs: lga_stress.geojson (%.1f KB), hourly_profiles.json (%.1f KB), metadata.json (%.1f KB)",
        time.time() - start_ts,
        geojson_kb,
        hourly_kb,
        meta_kb,
    )
    log.info("Live 72h tier counts: %s | Total ALA sightings matched: %d", tier_counts, total_matched)
    return 0


if __name__ == "__main__":
    sys.exit(main())
