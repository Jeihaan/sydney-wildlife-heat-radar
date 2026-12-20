export type SpeciesKey =
  | "ringtail_possum"
  | "brushtail_possum"
  | "koala"
  | "flying_fox";

export type SpeciesFilter = "all" | SpeciesKey;

export type RiskTier = "Low" | "Elevated" | "High" | "Critical";

export type HorizonHours = 24 | 48 | 72;

export type RadarMode = "live" | "simulate";

export interface SpeciesCounts {
  ringtail_possum: number;
  brushtail_possum: number;
  koala: number;
  flying_fox: number;
}

export interface LgaBaseProperties {
  lga_code_2021: string;
  lga_name_2021: string;
  area_albers_sqkm: number;
  centroid_lat: number;
  centroid_lng: number;
  bbox: [number, number, number, number];
  canopy_pct: number;
  impervious_pct: number | null;
  heat_island_tier: string;
  subregion: string;
  canopy_source_status?: "official_seed" | "baseline_estimate" | string;
  species_counts: SpeciesCounts;
  total_sightings: number;
}

export interface ScoredLgaMetrics {
  peak_temp_c: number;
  peak_apparent_c: number;
  effective_peak_c: number;
  canopy_penalty_c: number;
  hours_above_35c: number;
  hours_above_38c: number;
  hours_above_42c: number;
  effective_hours_above_38c: number;
  effective_hours_above_42c: number;
  max_overnight_min_c: number;
  thermal_score_100: number;
  exposure_score_100: number;
  canopy_deficit_score_100: number;
  risk_score: number;
  risk_tier: RiskTier;
  triage_summary: string;
  filtered_sightings: number;
}

export type LgaProperties = LgaBaseProperties & ScoredLgaMetrics;

export interface LgaFeature {
  type: "Feature";
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  properties: LgaBaseProperties & Partial<ScoredLgaMetrics>;
}

export interface LgaFeatureCollection {
  type: "FeatureCollection";
  features: LgaFeature[];
}

export interface HourlyProfile {
  temperature_2m: number[];
  apparent_temperature: number[];
  relative_humidity_2m: number[];
  wind_speed_10m: number[];
}

export interface HourlyProfilesData {
  timezone: string;
  times: string[];
  profiles: Record<string, HourlyProfile>;
}

export interface SourceStatus {
  source: string;
  status: string;
  cached?: boolean;
  error?: string;
  model?: string;
  timezone?: string;
  year_filter?: string;
  page_size_per_species?: number;
  aggregation_method?: string;
  raw_coordinates_retained?: boolean;
  species_summary?: Record<
    string,
    {
      scientific_name: string;
      common_name: string;
      total_records_in_bbox: number;
      sampled_records: number;
      matched_to_lgas: number;
      note: string;
    }
  >;
  file?: string;
  url?: string;
  official_lga_count?: number;
  total_lga_count?: number;
  fallback_lgas?: string[];
  ingest_helper?: string;
}

export interface Metadata {
  app_name: string;
  generated_at_utc: string;
  forecast_start_local: string | null;
  forecast_end_local: string | null;
  forecast_hours: number;
  lga_count: number;
  total_matched_sightings: number;
  tier_counts_live_72h: Record<RiskTier, number>;
  canopy_source_title?: string;
  canopy_source_url?: string;
  canopy_official_lga_count?: number;
  canopy_total_lga_count?: number;
  canopy_fallback_lgas?: string[];
  bbox: {
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
  };
  scoring_model: {
    weights: {
      thermal: number;
      exposure: number;
      canopy_deficit: number;
    };
    calibration_note?: string;
    species_labels: Record<SpeciesFilter, string>;
    canopy_penalty_rule: string;
    tier_thresholds: Record<RiskTier, string>;
  };
  sources: {
    abs: SourceStatus;
    open_meteo: SourceStatus;
    ala: SourceStatus;
    canopy: SourceStatus;
  };
  licences: Array<{
    name: string;
    licence: string;
    url: string;
  }>;
  governance: {
    sensitive_species_rule: string;
    benchmark_acknowledgement: string;
  };
  pipeline_runtime_s: number;
}
