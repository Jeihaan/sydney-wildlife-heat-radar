import React from "react";
import {
  Activity,
  Clock,
  Flame,
  Info,
  Radio,
  ShieldAlert,
} from "lucide-react";
import type {
  HorizonHours,
  Metadata,
  RadarMode,
  SpeciesFilter,
} from "../types/radar";
import { SPECIES_KEYS, SPECIES_LABELS } from "../lib/scoring";

interface TopControlBarProps {
  mode: RadarMode;
  onModeChange: (mode: RadarMode) => void;
  simOffsetC: number;
  simTargetPeakC: number;
  speciesFilter: SpeciesFilter;
  onSpeciesChange: (species: SpeciesFilter) => void;
  horizon: HorizonHours;
  onHorizonChange: (horizon: HorizonHours) => void;
  metadata: Metadata | null;
  onOpenMethodology: () => void;
}

const HORIZONS: Array<{ value: HorizonHours; label: string }> = [
  { value: 24, label: "Next 24h" },
  { value: 48, label: "48h" },
  { value: 72, label: "72h Peak" },
];

const ALL_FILTERS: SpeciesFilter[] = ["all", ...SPECIES_KEYS];

export const TopControlBar: React.FC<TopControlBarProps> = ({
  mode,
  onModeChange,
  simOffsetC,
  simTargetPeakC,
  speciesFilter,
  onSpeciesChange,
  horizon,
  onHorizonChange,
  metadata,
  onOpenMethodology,
}) => {
  const isCached =
    metadata?.sources.abs.cached ||
    metadata?.sources.open_meteo.cached ||
    metadata?.sources.ala.cached;

  const updatedLabel = metadata?.generated_at_utc
    ? new Date(metadata.generated_at_utc).toLocaleString("en-AU", {
        timeZone: "Australia/Sydney",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <header className="z-20 border-b border-ops-border bg-ops-panel/95 backdrop-blur-md">
      {/* Row 1: Brand + Mode Toggle + Methodology */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-gradient-to-br from-amber-500/20 to-red-600/20 text-amber-300 shadow-inner">
            <Radio className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold tracking-tight text-ops-text sm:text-base">
                Urban Heatwave Wildlife Stress Radar
              </h1>
              <span className="hidden rounded border border-ops-border bg-ops-card px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ops-muted md:inline-block">
                Greater Sydney
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ops-muted">
              <span className="inline-flex items-center gap-1">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isCached ? "bg-amber-400" : "bg-emerald-400"
                  }`}
                />
                {isCached ? "Cached fallback" : "Live open data"}
              </span>
              <span className="hidden sm:inline">•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Updated {updatedLabel}
              </span>
              {metadata && (
                <>
                  <span className="hidden md:inline">•</span>
                  <span className="hidden md:inline">
                    {metadata.lga_count} LGAs ·{" "}
                    {metadata.total_matched_sightings.toLocaleString()} ALA
                    records (aggregated)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Critical Mode Toggle + Info button */}
        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-lg border border-ops-border bg-ops-bg p-0.5"
            role="group"
            aria-label="Forecast mode"
          >
            <button
              type="button"
              onClick={() => onModeChange("live")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                mode === "live"
                  ? "bg-ops-card text-emerald-300 shadow-sm ring-1 ring-emerald-500/40"
                  : "text-ops-muted hover:text-ops-text"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Live 72h Forecast</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange("simulate")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                mode === "simulate"
                  ? "bg-red-600/25 text-red-200 shadow-sm ring-1 ring-red-500/60"
                  : "text-ops-muted hover:text-amber-200"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                Simulate Extreme Heatwave (+{simOffsetC.toFixed(0)}°C /{" "}
                {simTargetPeakC.toFixed(0)}°C)
              </span>
              <span className="sm:hidden">Simulate Heatwave</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenMethodology}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ops-border bg-ops-card px-2.5 py-1.5 text-xs font-medium text-ops-muted transition hover:border-slate-500 hover:text-ops-text"
            title="Methodology, data licences & provenance"
          >
            <Info className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Methodology</span>
          </button>
        </div>
      </div>

      {/* Simulation banner when active */}
      {mode === "simulate" && (
        <div className="flex items-center gap-2 border-t border-red-500/35 bg-red-950/55 px-4 py-1.5 text-[11px] text-red-100">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-300" />
          <span>
            <strong>SIMULATION ACTIVE:</strong> Adding{" "}
            <strong className="font-mono">+{simOffsetC.toFixed(1)}°C</strong> to
            all hourly Open-Meteo temperatures to model an extreme Western Sydney
            heatwave event (peak air{" "}
            <strong className="font-mono">{simTargetPeakC.toFixed(1)}°C</strong>
            ). Scores recomputed live in browser using the identical formula.
          </span>
        </div>
      )}

      {/* Row 2: Species Pills + Time Horizon Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ops-border/70 bg-ops-bg/60 px-4 py-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by urban wildlife species"
        >
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-ops-muted">
            Species
          </span>
          {ALL_FILTERS.map((key) => {
            const active = speciesFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSpeciesChange(key)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all ${
                  active
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-200 shadow-sm"
                    : "border-ops-border bg-ops-panel/80 text-ops-muted hover:border-slate-500 hover:text-ops-text"
                }`}
              >
                {SPECIES_LABELS[key]}
              </button>
            );
          })}
        </div>

        <div
          className="flex items-center rounded-lg border border-ops-border bg-ops-panel p-0.5"
          role="group"
          aria-label="Forecast horizon"
        >
          {HORIZONS.map((h) => {
            const active = horizon === h.value;
            return (
              <button
                key={h.value}
                type="button"
                onClick={() => onHorizonChange(h.value)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? "bg-slate-700/80 text-white shadow-sm"
                    : "text-ops-muted hover:text-ops-text"
                }`}
              >
                {h.label}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
