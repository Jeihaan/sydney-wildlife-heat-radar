"""Helper script to ingest an official NSW SEED GeoPackage or CSV into
`pipeline/data/sydney_canopy_baseline.csv`.

Example sources on NSW SEED (https://datasets.seed.nsw.gov.au/):
  - Greater Sydney Urban Vegetation Cover (Modified Mesh Block / SA1 GeoPackage)
  - Greater Sydney Urban Heat Island (UHI) GeoPackage / CSV

Usage:
  python pipeline/ingest_seed_layer.py \
    --input /path/to/NSW_SEED_Urban_Vegetation_Cover.gpkg \
    --canopy-col pc_veg_canopy \
    --output pipeline/data/sydney_canopy_baseline.csv
"""

from __future__ import annotations

import argparse
from pathlib import Path

import geopandas as gpd
import pandas as pd
import requests

ABS_LGA_ENDPOINT = (
    "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/FeatureServer/1/query"
)
SYDNEY_BBOX = "150.50,-34.25,151.45,-33.35"


def fetch_sydney_lgas() -> gpd.GeoDataFrame:
    params = {
        "where": "state_name_2021='New South Wales'",
        "geometry": SYDNEY_BBOX,
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "lga_code_2021,lga_name_2021,area_albers_sqkm",
        "f": "geojson",
        "geometryPrecision": "4",
        "maxAllowableOffset": "0.002",
    }
    resp = requests.get(ABS_LGA_ENDPOINT, params=params, timeout=45)
    resp.raise_for_status()
    return gpd.GeoDataFrame.from_features(resp.json()["features"], crs="EPSG:4326")


def classify_uhi_tier(canopy_pct: float) -> str:
    if canopy_pct >= 35.0:
        return "Low"
    if canopy_pct >= 22.0:
        return "Moderate"
    if canopy_pct >= 17.0:
        return "High"
    return "Severe"


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Ingest an official NSW SEED canopy/UHI layer into sydney_canopy_baseline.csv"
    )
    parser.add_argument(
        "--input",
        required=True,
        help="Path to downloaded NSW SEED GeoPackage (.gpkg), Shapefile (.shp), or CSV (.csv)",
    )
    parser.add_argument(
        "--layer",
        default=None,
        help="Optional layer name inside a multi-layer GeoPackage",
    )
    parser.add_argument(
        "--canopy-col",
        required=True,
        help="Column name containing tree canopy percentage (0-100)",
    )
    parser.add_argument(
        "--impervious-col",
        default=None,
        help="Optional column name containing impervious surface percentage (0-100)",
    )
    parser.add_argument(
        "--output",
        default=str(Path(__file__).parent / "data" / "sydney_canopy_baseline.csv"),
        help="Output CSV path",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    if not input_path.exists():
        raise FileNotFoundError(f"Input file not found: {input_path}")

    print(f"Loading ABS Greater Sydney LGA boundaries...")
    lgas = fetch_sydney_lgas().to_crs("EPSG:7856")  # GDA2020 / MGA zone 56

    if input_path.suffix.lower() == ".csv":
        df = pd.read_csv(input_path)
        name_col = next(
            (c for c in df.columns if "lga" in c.lower() and "name" in c.lower()),
            None,
        )
        if not name_col:
            raise ValueError(
                "CSV must contain an LGA name column (e.g. 'lga_name_2021' or 'LGA_NAME')."
            )
        out = pd.DataFrame(
            {
                "lga_name_2021": df[name_col].astype(str).str.strip(),
                "canopy_pct": pd.to_numeric(df[args.canopy_col], errors="coerce").round(1),
                "impervious_pct": (
                    pd.to_numeric(df[args.impervious_col], errors="coerce").round(0)
                    if args.impervious_col and args.impervious_col in df.columns
                    else pd.NA
                ),
            }
        )
    else:
        print(f"Reading spatial layer from {input_path}...")
        seed_gdf = gpd.read_file(input_path, layer=args.layer)
        if seed_gdf.crs is None:
            raise ValueError("Input spatial file has no CRS defined.")
        seed_gdf = seed_gdf.to_crs(lgas.crs)

        cols = [args.canopy_col, "geometry"]
        if args.impervious_col and args.impervious_col in seed_gdf.columns:
            cols.append(args.impervious_col)

        # Area-weighted intersection aggregation per LGA
        print("Computing area-weighted canopy averages per LGA...")
        inter = gpd.overlay(
            lgas[["lga_name_2021", "geometry"]],
            seed_gdf[cols],
            how="intersection",
        )
        inter["piece_area_m2"] = inter.geometry.area
        inter[args.canopy_col] = pd.to_numeric(inter[args.canopy_col], errors="coerce")
        inter = inter.dropna(subset=[args.canopy_col])

        rows = []
        for lga_name, grp in inter.groupby("lga_name_2021"):
            total_area = grp["piece_area_m2"].sum()
            if total_area <= 0:
                continue
            canopy_wmean = (grp[args.canopy_col] * grp["piece_area_m2"]).sum() / total_area
            imp_wmean = pd.NA
            if args.impervious_col and args.impervious_col in grp.columns:
                imp_vals = pd.to_numeric(grp[args.impervious_col], errors="coerce")
                valid = grp.loc[imp_vals.notna()]
                if not valid.empty and valid["piece_area_m2"].sum() > 0:
                    imp_wmean = round(
                        (imp_vals.loc[valid.index] * valid["piece_area_m2"]).sum()
                        / valid["piece_area_m2"].sum()
                    )
            rows.append(
                {
                    "lga_name_2021": lga_name,
                    "canopy_pct": round(float(canopy_wmean), 1),
                    "impervious_pct": imp_wmean,
                }
            )
        out = pd.DataFrame(rows)

    out["heat_island_tier"] = out["canopy_pct"].apply(classify_uhi_tier)
    out["subregion"] = "NSW SEED Import"
    out["source_note"] = f"Imported from {input_path.name}"
    out = out.sort_values("lga_name_2021")

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(output_path, index=False)
    print(f"Wrote {len(out)} LGA rows to {output_path}")


if __name__ == "__main__":
    main()
