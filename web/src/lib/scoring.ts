/**
 * Auditable, deterministic wildlife heat-stress scoring model.
 * Mirrors `pipeline/scoring.py` exactly for live client-side recomputation.
 */

import type {
  HorizonHours,
  HourlyProfilesData,
  LgaBaseProperties,
  LgaProperties,
  RiskTier,
  SpeciesCounts,
  SpeciesFilter,
  SpeciesKey,
} from "../types/radar";

export const WEIGHTS = {
  thermal: 0.55,
  exposure: 0.3,
  canopy_deficit: 0.15,
} as const;

export const SPECIES_KEYS: SpeciesKey[] = [
  "ringtail_possum",
  "brushtail_possum",
  "koala",
  "flying_fox",
];

export const SPECIES_LABELS: Record<SpeciesFilter, string> = {
  all: "All Species",
  ringtail_possum: "Ringtail Possum",
  brushtail_possum: "Brushtail Possum",
  koala: "Koala",
  flying_fox: "Grey-headed Flying-fox",
};

export const SPECIES_SCIENTIFIC: Record<SpeciesKey, string> = {
  ringtail_possum: "Pseudocheirus peregrinus",
  brushtail_possum: "Trichosurus vulpecula",
  koala: "Phascolarctos cinereus",
  flying_fox: "Pteropus poliocephalus",
};

export const TIER_COLORS: Record<RiskTier, string> = {
  Low: "#5d8c78", // Muted Sage
  Elevated: "#d9a036", // Amber
  High: "#d96b27", // Deep Orange
  Critical: "#c82d3a", // Crimson
};

export const TIER_BADGE_CLASSES: Record<RiskTier, string> = {
  Low: "bg-[#5d8c78]/20 text-[#9ad1b9] border-[#5d8c78]/40",
  Elevated: "bg-[#d9a036]/20 text-[#f2cb7e] border-[#d9a036]/45",
  High: "bg-[#d96b27]/20 text-[#f5ab7d] border-[#d96b27]/45",
  Critical: "bg-[#c82d3a]/25 text-[#f79ca5] border-[#c82d3a]/55",
};

function clamp(val: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function canopyPenaltyC(canopyPct: number): number {
  if (canopyPct >= 35.0) return 0.0;
  if (canopyPct <= 15.0) return 3.0;
  return round2((3.0 * (35.0 - canopyPct)) / 20.0);
}

export function classifyTier(score: number): RiskTier {
  if (score >= 80) return "Critical";
  if (score >= 60) return "High";
  if (score >= 35) return "Elevated";
  return "Low";
}

function computeOvernightMaxMin(
  times: string[],
  temps: number[],
  horizonHours: number
): number {
  const nights = new Map<string, number[]>();
  const sliceEnd = Math.min(times.length, temps.length, horizonHours);

  for (let i = 0; i < sliceEnd; i++) {
    const ts = times[i];
    const parts = ts.split("T");
    if (parts.length !== 2) continue;
    const datePart = parts[0];
    const hour = Number.parseInt(parts[1].split(":")[0], 10);
    if (Number.isNaN(hour)) continue;

    if (hour >= 22 || hour <= 6) {
      let nightKey = `${datePart}_night`;
      if (hour <= 6) {
        const d = new Date(`${datePart}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - 1);
        nightKey = `${d.toISOString().slice(0, 10)}_night`;
      }
      const list = nights.get(nightKey) ?? [];
      list.push(temps[i]);
      nights.set(nightKey, list);
    }
  }

  if (nights.size === 0) {
    if (sliceEnd === 0) return 0;
    return round1(Math.min(...temps.slice(0, sliceEnd)));
  }

  const nightMins: number[] = [];
  for (const vals of nights.values()) {
    if (vals.length > 0) nightMins.push(Math.min(...vals));
  }
  return round1(Math.max(...nightMins));
}

export function computeSimulatedOffset(
  lgas: LgaBaseProperties[],
  hourly: HourlyProfilesData | null,
  horizonHours: HorizonHours
): { offsetC: number; targetPeakC: number } {
  if (!hourly || lgas.length === 0) {
    return { offsetC: 10.0, targetPeakC: 43.0 };
  }

  let maxLivePeak = -Infinity;
  const nMax = Math.min(hourly.times.length, horizonHours);
  for (const lga of lgas) {
    const temps = hourly.profiles[lga.lga_code_2021]?.temperature_2m ?? [];
    for (let i = 0; i < Math.min(temps.length, nMax); i++) {
      if (temps[i] > maxLivePeak) maxLivePeak = temps[i];
    }
  }
  if (!Number.isFinite(maxLivePeak)) {
    return { offsetC: 10.0, targetPeakC: 43.0 };
  }
  // Guarantee at least +10°C AND a realistic 43°C Western Sydney heatwave peak
  const offsetC = round1(Math.max(10.0, 43.0 - maxLivePeak));
  return {
    offsetC,
    targetPeakC: round1(maxLivePeak + offsetC),
  };
}

function topSpeciesPhrase(counts: SpeciesCounts): string {
  const shortNames: Record<SpeciesKey, string> = {
    ringtail_possum: "ringtail possum",
    brushtail_possum: "brushtail possum",
    koala: "koala",
    flying_fox: "flying-fox",
  };
  const ranked = SPECIES_KEYS.map((k) => ({ key: k, count: counts[k] ?? 0 })).sort(
    (a, b) => b.count - a.count
  );
  const active = ranked
    .filter((r) => r.count > 0)
    .slice(0, 2)
    .map((r) => shortNames[r.key]);
  return active.length > 0 ? active.join(" / ") : "low recorded wildlife";
}

function buildTriageSummary(
  lgaName: string,
  tier: RiskTier,
  effectivePeakC: number,
  effectiveHoursAbove38c: number,
  canopyPct: number,
  counts: SpeciesCounts
): string {
  const speciesNote = topSpeciesPhrase(counts);
  const hrsNote =
    effectiveHoursAbove38c > 0
      ? `${effectiveHoursAbove38c} hr${effectiveHoursAbove38c === 1 ? "" : "s"} ≥ 38°C`
      : "0 hrs ≥ 38°C";

  let action: string;
  if (tier === "Critical") {
    action =
      "pre-stage hydration, shade & afternoon emergency triage capacity immediately.";
  } else if (tier === "High") {
    action = "alert carers and prepare peak-afternoon intake and rehydration kits.";
  } else if (tier === "Elevated") {
    action =
      "monitor low-canopy pockets, roof cavities, and juvenile possums/fledglings.";
  } else {
    action = "maintain routine rescue standby and monitor forecast updates.";
  }

  return `${lgaName}: Effective peak ${effectivePeakC.toFixed(1)}°C (${hrsNote}) with ${Math.round(canopyPct)}% canopy and ${speciesNote} presence — ${action}`;
}

export function getOperationalCue(
  tier: RiskTier,
  speciesFilter: SpeciesFilter,
  counts: SpeciesCounts
): string {
  const primary =
    speciesFilter !== "all"
      ? speciesFilter
      : SPECIES_KEYS.reduce((best, k) =>
          (counts[k] ?? 0) > (counts[best] ?? 0) ? k : best
        );

  const speciesCue: Record<SpeciesKey, string> = {
    ringtail_possum:
      "Check roof cavities, unshaded backyard dreys, and hedge lines where Ringtail Possums succumb early to radiative heat.",
    brushtail_possum:
      "Watch for daytime disorientation near warm brick eaves, sheds, and low-canopy street trees.",
    koala:
      "Coordinate with specialist macropod/koala carers for shade access and ground-level sightings along peri-urban edges (never share exact locations publicly).",
    flying_fox:
      "Cross-check specialist camp alerts on WSU heatstress.flyingfoxes.info and coordinate misting/pup-rescue teams via licensed supervisors only.",
  };

  if (tier === "Critical") {
    return `Surge readiness: pre-position subcutaneous fluids, shaded transport crates, and afternoon triage shifts. ${speciesCue[primary]}`;
  }
  if (tier === "High") {
    return `Elevated readiness: confirm carer intake capacity for 14:00–19:00 peaks and keep hydration kits stocked. ${speciesCue[primary]}`;
  }
  if (tier === "Elevated") {
    return `Watch status: keep local volunteers briefed for early-heat callouts in low-canopy suburbs. ${speciesCue[primary]}`;
  }
  return `Routine status: standard dispatch posture; review the next 6-hourly Open-Meteo refresh for incoming heat troughs. ${speciesCue[primary]}`;
}

export function scoreAllLgas(
  lgas: LgaBaseProperties[],
  hourly: HourlyProfilesData,
  horizonHours: HorizonHours,
  speciesFilter: SpeciesFilter,
  tempOffsetC: number
): LgaProperties[] {
  // 1. Log-normalised ALA occurrence density across selected species
  const logDensities = new Map<string, number>();
  const filteredCounts = new Map<string, number>();
  let maxLogDensity = 0;

  for (const lga of lgas) {
    const area = Math.max(lga.area_albers_sqkm || 1, 1);
    const count =
      speciesFilter === "all"
        ? SPECIES_KEYS.reduce((s, k) => s + (lga.species_counts[k] ?? 0), 0)
        : lga.species_counts[speciesFilter] ?? 0;
    filteredCounts.set(lga.lga_code_2021, count);
    const ld = Math.log1p(count / area);
    logDensities.set(lga.lga_code_2021, ld);
    if (ld > maxLogDensity) maxLogDensity = ld;
  }

  // 2. Score each LGA deterministically
  return lgas.map((lga) => {
    const profile = hourly.profiles[lga.lga_code_2021];
    const temps = profile?.temperature_2m ?? [];
    const apparent = profile?.apparent_temperature ?? [];
    const n = Math.min(hourly.times.length, temps.length, apparent.length, horizonHours);
    const penalty = canopyPenaltyC(lga.canopy_pct);

    const adjTemps: number[] = [];
    const adjApparent: number[] = [];
    const effTemps: number[] = [];

    for (let i = 0; i < n; i++) {
      const t = temps[i] + tempOffsetC;
      const a = apparent[i] + tempOffsetC;
      adjTemps.push(t);
      adjApparent.push(a);
      effTemps.push(t + penalty);
    }

    const peakTemp = n > 0 ? Math.max(...adjTemps) : 0;
    const peakApparent = n > 0 ? Math.max(...adjApparent) : 0;
    const effectivePeak = peakTemp + penalty;

    const hrs35 = adjTemps.filter((t) => t >= 35.0).length;
    const hrs38 = adjTemps.filter((t) => t >= 38.0).length;
    const hrs42 = adjTemps.filter((t) => t >= 42.0).length;
    const effHrs38 = effTemps.filter((t) => t >= 38.0).length;
    const effHrs42 = effTemps.filter((t) => t >= 42.0).length;

    const maxOvernightMin = computeOvernightMaxMin(hourly.times, adjTemps, n);

    const peakComponent = clamp(((effectivePeak - 26.0) / 17.0) * 85.0, 0, 88);
    const durationBonus = Math.min(12.0, effHrs38 * 1.5 + effHrs42 * 2.5);
    const overnightBonus = clamp(((maxOvernightMin - 20.0) / 6.0) * 12.0, 0, 12);
    const extremeBonus =
      effectivePeak >= 42.0 ? 6.0 : effectivePeak >= 38.0 ? 3.0 : 0.0;

    const thermalScore100 = round1(
      clamp(peakComponent + durationBonus + overnightBonus + extremeBonus, 0, 100)
    );

    const ld = logDensities.get(lga.lga_code_2021) ?? 0;
    const exposureScore100 =
      maxLogDensity > 0 ? round1(clamp((ld / maxLogDensity) * 100, 0, 100)) : 0;

    const canopyDeficitScore100 = round1(clamp(100.0 - lga.canopy_pct, 0, 100));

    const riskScore = round1(
      clamp(
        WEIGHTS.thermal * thermalScore100 +
          WEIGHTS.exposure * exposureScore100 +
          WEIGHTS.canopy_deficit * canopyDeficitScore100,
        0,
        100
      )
    );
    const riskTier = classifyTier(riskScore);

    return {
      ...lga,
      peak_temp_c: round1(peakTemp),
      peak_apparent_c: round1(peakApparent),
      effective_peak_c: round1(effectivePeak),
      canopy_penalty_c: round1(penalty),
      hours_above_35c: hrs35,
      hours_above_38c: hrs38,
      hours_above_42c: hrs42,
      effective_hours_above_38c: effHrs38,
      effective_hours_above_42c: effHrs42,
      max_overnight_min_c: maxOvernightMin,
      thermal_score_100: thermalScore100,
      exposure_score_100: exposureScore100,
      canopy_deficit_score_100: canopyDeficitScore100,
      risk_score: riskScore,
      risk_tier: riskTier,
      filtered_sightings: filteredCounts.get(lga.lga_code_2021) ?? 0,
      triage_summary: buildTriageSummary(
        lga.lga_name_2021,
        riskTier,
        round1(effectivePeak),
        effHrs38,
        lga.canopy_pct,
        lga.species_counts
      ),
    };
  });
}
