"""Auditable, deterministic wildlife heat-stress scoring model.

Mirrors `web/src/lib/scoring.ts` exactly so the frontend can recompute
scores live across time horizons, species filters, and simulated heatwaves.
"""

from __future__ import annotations

import math
from typing import Any

WEIGHTS = {
    "thermal": 0.55,
    "exposure": 0.30,
    "canopy_deficit": 0.15,
}

SPECIES_KEYS = [
    "ringtail_possum",
    "brushtail_possum",
    "koala",
    "flying_fox",
]

SPECIES_LABELS = {
    "all": "All Species",
    "ringtail_possum": "Ringtail Possum",
    "brushtail_possum": "Brushtail Possum",
    "koala": "Koala",
    "flying_fox": "Grey-headed Flying-fox",
}

ALERT_TIERS = [
    ("Critical", 80),
    ("High", 60),
    ("Elevated", 35),
    ("Low", 0),
]


def clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, val))


def canopy_penalty_c(canopy_pct: float) -> float:
    """Urban microclimate temperature uplift (°C).

    +0.0°C when canopy >= 35%, scaling smoothly up to +3.0°C when canopy <= 15%.
    """
    if canopy_pct >= 35.0:
        return 0.0
    if canopy_pct <= 15.0:
        return 3.0
    return round(3.0 * (35.0 - canopy_pct) / 20.0, 2)


def classify_tier(score: float) -> str:
    for label, threshold in ALERT_TIERS:
        if score >= threshold:
            return label
    return "Low"


def compute_overnight_max_min(
    times: list[str],
    temps: list[float],
    horizon_hours: int,
) -> float:
    """Compute highest night-time minimum temp (22:00–06:00 local) within horizon.

    Falls back to overall minimum of the slice if fewer than 2 night hours exist.
    """
    nights: dict[str, list[float]] = {}
    slice_end = min(len(times), len(temps), horizon_hours)

    for i in range(slice_end):
        ts = times[i]
        # Expected ISO string in Australia/Sydney local time: YYYY-MM-DDTHH:MM
        try:
            date_part, time_part = ts.split("T")
            hour = int(time_part.split(":")[0])
        except (ValueError, IndexError):
            continue

        if hour >= 22 or hour <= 6:
            # Group evening hours (22-23) with the following morning (00-06)
            if hour >= 22:
                night_key = f"{date_part}_night"
            else:
                # Assign morning to the preceding evening bucket using date ordinal
                from datetime import date, timedelta

                try:
                    d = date.fromisoformat(date_part) - timedelta(days=1)
                    night_key = f"{d.isoformat()}_night"
                except ValueError:
                    night_key = f"{date_part}_morning"
            nights.setdefault(night_key, []).append(temps[i])

    if not nights:
        return round(min(temps[:slice_end]) if slice_end > 0 else 0.0, 1)

    night_mins = [min(vals) for vals in nights.values() if vals]
    return round(max(night_mins), 1)


def compute_thermal_metrics(
    times: list[str],
    temps: list[float],
    apparent_temps: list[float],
    canopy_pct: float,
    horizon_hours: int = 72,
    temp_offset_c: float = 0.0,
) -> dict[str, Any]:
    """Compute deterministic thermal stress metrics for a given horizon."""
    n = min(len(times), len(temps), len(apparent_temps), horizon_hours)
    if n == 0:
        return {
            "peak_temp_c": 0.0,
            "peak_apparent_c": 0.0,
            "effective_peak_c": 0.0,
            "canopy_penalty_c": round(canopy_penalty_c(canopy_pct), 1),
            "hours_above_35c": 0,
            "hours_above_38c": 0,
            "hours_above_42c": 0,
            "effective_hours_above_38c": 0,
            "effective_hours_above_42c": 0,
            "max_overnight_min_c": 0.0,
            "thermal_score_100": 0.0,
        }

    penalty = canopy_penalty_c(canopy_pct)
    adj_temps = [t + temp_offset_c for t in temps[:n]]
    adj_apparent = [a + temp_offset_c for a in apparent_temps[:n]]
    eff_temps = [t + penalty for t in adj_temps]

    peak_temp = max(adj_temps)
    peak_apparent = max(adj_apparent)
    effective_peak = peak_temp + penalty

    hrs_35 = sum(1 for t in adj_temps if t >= 35.0)
    hrs_38 = sum(1 for t in adj_temps if t >= 38.0)
    hrs_42 = sum(1 for t in adj_temps if t >= 42.0)
    eff_hrs_38 = sum(1 for t in eff_temps if t >= 38.0)
    eff_hrs_42 = sum(1 for t in eff_temps if t >= 42.0)

    max_overnight_min = compute_overnight_max_min(times, adj_temps, n)

    # Thermal severity sub-score (0–100)
    # Calibrated to urban wildlife thermal thresholds:
    # 26°C eff -> 0, 32°C -> 30, 35°C -> 45, 38°C -> 60+, 42°C -> 80+ (peak), plus duration & warm-night bonuses
    peak_component = clamp((effective_peak - 26.0) / 17.0 * 85.0, 0.0, 88.0)
    duration_bonus = min(12.0, eff_hrs_38 * 1.5 + eff_hrs_42 * 2.5)
    overnight_bonus = clamp((max_overnight_min - 20.0) / 6.0 * 12.0, 0.0, 12.0)
    # Acute extreme-heat threshold bonus
    extreme_bonus = 6.0 if effective_peak >= 42.0 else (3.0 if effective_peak >= 38.0 else 0.0)

    thermal_score_100 = round(
        clamp(peak_component + duration_bonus + overnight_bonus + extreme_bonus, 0.0, 100.0),
        1,
    )

    return {
        "peak_temp_c": round(peak_temp, 1),
        "peak_apparent_c": round(peak_apparent, 1),
        "effective_peak_c": round(effective_peak, 1),
        "canopy_penalty_c": round(penalty, 1),
        "hours_above_35c": hrs_35,
        "hours_above_38c": hrs_38,
        "hours_above_42c": hrs_42,
        "effective_hours_above_38c": eff_hrs_38,
        "effective_hours_above_42c": eff_hrs_42,
        "max_overnight_min_c": round(max_overnight_min, 1),
        "thermal_score_100": thermal_score_100,
    }


def compute_exposure_scores(
    lgas: list[dict[str, Any]],
    species_filter: str = "all",
) -> dict[str, float]:
    """Log-normalised ALA occurrence density (0–100) across the given LGAs."""
    log_densities: dict[str, float] = {}
    for lga in lgas:
        code = lga["lga_code_2021"]
        area = max(float(lga.get("area_albers_sqkm") or 1.0), 1.0)
        counts = lga.get("species_counts", {})
        if species_filter == "all":
            count = sum(int(counts.get(k, 0)) for k in SPECIES_KEYS)
        else:
            count = int(counts.get(species_filter, 0))
        density = count / area
        log_densities[code] = math.log1p(density)

    max_ld = max(log_densities.values(), default=0.0)
    if max_ld <= 0.0:
        return {code: 0.0 for code in log_densities}

    return {
        code: round(clamp(val / max_ld * 100.0, 0.0, 100.0), 1)
        for code, val in log_densities.items()
    }


def compute_canopy_deficit_score(canopy_pct: float) -> float:
    """Inverse of LGA urban tree canopy coverage (0–100)."""
    return round(clamp(100.0 - canopy_pct, 0.0, 100.0), 1)


def top_species_phrase(species_counts: dict[str, int]) -> str:
    short_names = {
        "ringtail_possum": "ringtail possum",
        "brushtail_possum": "brushtail possum",
        "koala": "koala",
        "flying_fox": "flying-fox",
    }
    ranked = sorted(
        [(k, int(species_counts.get(k, 0))) for k in SPECIES_KEYS],
        key=lambda x: x[1],
        reverse=True,
    )
    active = [short_names[k] for k, c in ranked if c > 0][:2]
    if not active:
        return "low recorded wildlife"
    return " / ".join(active)


def build_triage_summary(
    lga_name: str,
    tier: str,
    effective_peak_c: float,
    effective_hours_above_38c: int,
    canopy_pct: float,
    species_counts: dict[str, int],
) -> str:
    species_note = top_species_phrase(species_counts)
    hrs_note = (
        f"{effective_hours_above_38c} hr{'s' if effective_hours_above_38c != 1 else ''} ≥ 38°C"
        if effective_hours_above_38c > 0
        else "0 hrs ≥ 38°C"
    )
    if tier == "Critical":
        action = "pre-stage hydration, shade & afternoon emergency triage capacity immediately."
    elif tier == "High":
        action = "alert carers and prepare peak-afternoon intake and rehydration kits."
    elif tier == "Elevated":
        action = "monitor low-canopy pockets, roof cavities, and juvenile possums/fledglings."
    else:
        action = "maintain routine rescue standby and monitor forecast updates."

    return (
        f"{lga_name}: Effective peak {effective_peak_c:.1f}°C ({hrs_note}) "
        f"with {canopy_pct:.0f}% canopy and {species_note} presence — {action}"
    )


def score_all_lgas(
    lgas: list[dict[str, Any]],
    hourly_profiles: dict[str, dict[str, Any]],
    times: list[str],
    horizon_hours: int = 72,
    species_filter: str = "all",
    temp_offset_c: float = 0.0,
) -> list[dict[str, Any]]:
    exposure_map = compute_exposure_scores(lgas, species_filter=species_filter)
    results = []

    for lga in lgas:
        code = lga["lga_code_2021"]
        name = lga["lga_name_2021"]
        canopy = float(lga["canopy_pct"])
        profile = hourly_profiles.get(code, {})
        temps = profile.get("temperature_2m", [])
        apparent = profile.get("apparent_temperature", [])

        thermal = compute_thermal_metrics(
            times=times,
            temps=temps,
            apparent_temps=apparent,
            canopy_pct=canopy,
            horizon_hours=horizon_hours,
            temp_offset_c=temp_offset_c,
        )
        exposure_100 = exposure_map.get(code, 0.0)
        canopy_def_100 = compute_canopy_deficit_score(canopy)

        weighted_score = (
            WEIGHTS["thermal"] * thermal["thermal_score_100"]
            + WEIGHTS["exposure"] * exposure_100
            + WEIGHTS["canopy_deficit"] * canopy_def_100
        )
        risk_score = round(clamp(weighted_score, 0.0, 100.0), 1)
        tier = classify_tier(risk_score)
        summary = build_triage_summary(
            lga_name=name,
            tier=tier,
            effective_peak_c=thermal["effective_peak_c"],
            effective_hours_above_38c=thermal["effective_hours_above_38c"],
            canopy_pct=canopy,
            species_counts=lga.get("species_counts", {}),
        )

        results.append(
            {
                **thermal,
                "exposure_score_100": exposure_100,
                "canopy_deficit_score_100": canopy_def_100,
                "risk_score": risk_score,
                "risk_tier": tier,
                "triage_summary": summary,
            }
        )

    return results
