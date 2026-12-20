import React, { useMemo } from "react";
import {
  AlertTriangle,
  Moon,
  Thermometer,
  Trees,
  Wind,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  HorizonHours,
  HourlyProfilesData,
  LgaProperties,
  SpeciesFilter,
} from "../types/radar";
import {
  SPECIES_KEYS,
  SPECIES_LABELS,
  SPECIES_SCIENTIFIC,
  TIER_BADGE_CLASSES,
  TIER_COLORS,
  WEIGHTS,
  getOperationalCue,
} from "../lib/scoring";

interface TriageDrawerProps {
  lga: LgaProperties | null;
  onClose: () => void;
  hourly: HourlyProfilesData | null;
  horizon: HorizonHours;
  speciesFilter: SpeciesFilter;
  tempOffsetC: number;
  isSimulated: boolean;
}

function formatTickLabel(iso: string): string {
  // Expected: 2026-12-20T14:00
  const parts = iso.split("T");
  if (parts.length !== 2) return iso;
  const datePart = parts[0];
  const hourStr = parts[1].slice(0, 2);
  const d = new Date(`${datePart}T12:00:00Z`);
  const dayName = d.toLocaleDateString("en-AU", {
    weekday: "short",
    timeZone: "UTC",
  });
  return `${dayName} ${hourStr}h`;
}

export const TriageDrawer: React.FC<TriageDrawerProps> = ({
  lga,
  onClose,
  hourly,
  horizon,
  speciesFilter,
  tempOffsetC,
  isSimulated,
}) => {
  const chartData = useMemo(() => {
    if (!lga || !hourly) return [];
    const profile = hourly.profiles[lga.lga_code_2021];
    if (!profile) return [];

    return hourly.times.map((ts, idx) => {
      const air = (profile.temperature_2m[idx] ?? 0) + tempOffsetC;
      const app = (profile.apparent_temperature[idx] ?? 0) + tempOffsetC;
      const eff = air + lga.canopy_penalty_c;
      return {
        index: idx,
        time: ts,
        label: formatTickLabel(ts),
        airTemp: Number(air.toFixed(1)),
        apparentTemp: Number(app.toFixed(1)),
        effectiveTemp: Number(eff.toFixed(1)),
        humidity: profile.relative_humidity_2m[idx] ?? 0,
        wind: profile.wind_speed_10m[idx] ?? 0,
      };
    });
  }, [lga, hourly, tempOffsetC]);

  if (!lga) return null;

  const tierColor = TIER_COLORS[lga.risk_tier];
  const operationalCue = getOperationalCue(
    lga.risk_tier,
    speciesFilter,
    lga.species_counts
  );

  const horizonEndLabel =
    chartData[Math.min(horizon - 1, chartData.length - 1)]?.label;

  const maxChartY = Math.max(
    46,
    ...chartData.map((d) =>
      Math.max(d.airTemp, d.apparentTemp, d.effectiveTemp)
    )
  );
  const minChartY = Math.min(
    14,
    ...chartData.map((d) => Math.min(d.airTemp, d.apparentTemp))
  );

  const breakdownRows = [
    {
      label: "Thermal Severity",
      weight: Math.round(WEIGHTS.thermal * 100),
      score100: lga.thermal_score_100,
      weighted: WEIGHTS.thermal * lga.thermal_score_100,
      color: "#d96b27",
    },
    {
      label: `Wildlife Exposure (${SPECIES_LABELS[speciesFilter]})`,
      weight: Math.round(WEIGHTS.exposure * 100),
      score100: lga.exposure_score_100,
      weighted: WEIGHTS.exposure * lga.exposure_score_100,
      color: "#5ea1d7",
    },
    {
      label: "Canopy / Shade Deficit",
      weight: Math.round(WEIGHTS.canopy_deficit * 100),
      score100: lga.canopy_deficit_score_100,
      weighted: WEIGHTS.canopy_deficit * lga.canopy_deficit_score_100,
      color: "#d9a036",
    },
  ];

  const avgWind =
    chartData.length > 0
      ? (
          chartData
            .slice(0, horizon)
            .reduce((acc, d) => acc + d.wind, 0) /
          Math.min(horizon, chartData.length)
        ).toFixed(0)
      : "—";

  return (
    <aside
      aria-label={`${lga.lga_name_2021} triage details`}
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-ops-border bg-ops-panel/98 shadow-2xl backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-ops-border px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold text-ops-text">
              {lga.lga_name_2021}
            </h2>
            <span
              className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${
                TIER_BADGE_CLASSES[lga.risk_tier]
              }`}
            >
              {lga.risk_tier}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-ops-muted">
            {lga.subregion} · {lga.area_albers_sqkm.toFixed(0)} km² · UHI{" "}
            {lga.heat_island_tier}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-ops-border bg-ops-card p-1.5 text-ops-muted transition hover:border-slate-500 hover:text-ops-text"
          aria-label="Close triage drawer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Hero Score + Key Metrics */}
        <div className="rounded-xl border border-ops-border bg-ops-bg/75 p-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-ops-muted">
                Wildlife Heat-Stress Score ({horizon}h)
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span
                  className="font-mono text-3xl font-bold tabular-nums"
                  style={{ color: tierColor }}
                >
                  {lga.risk_score.toFixed(0)}
                </span>
                <span className="font-mono text-sm text-ops-muted">/ 100</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-right">
              <div className="rounded-lg border border-ops-border/70 bg-ops-card/60 px-2.5 py-1.5">
                <div className="text-[10px] text-ops-muted">Air Peak</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-ops-text">
                  {lga.peak_temp_c.toFixed(1)}°C
                </div>
              </div>
              <div className="rounded-lg border border-ops-border/70 bg-ops-card/60 px-2.5 py-1.5">
                <div className="text-[10px] text-ops-muted">Effective Peak</div>
                <div
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    lga.effective_peak_c >= 42
                      ? "text-red-300"
                      : lga.effective_peak_c >= 38
                      ? "text-orange-300"
                      : "text-amber-200"
                  }`}
                >
                  {lga.effective_peak_c.toFixed(1)}°C
                </div>
              </div>
            </div>
          </div>

          <p className="mt-3 border-t border-ops-border/60 pt-2.5 text-xs leading-relaxed text-slate-200">
            {lga.triage_summary}
          </p>

          {/* Compact microclimate pills */}
          <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10px]">
            <div className="flex items-center gap-1.5 rounded-md border border-ops-border/60 bg-ops-panel px-2 py-1.5">
              <Trees className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <div className="text-ops-muted">Canopy</div>
                <div className="font-mono font-semibold text-ops-text">
                  {lga.canopy_pct.toFixed(1)}%{" "}
                  <span className="text-amber-300">
                    (+{lga.canopy_penalty_c.toFixed(1)}°)
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 rounded-md border border-ops-border/60 bg-ops-panel px-2 py-1.5">
              <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
              <div className="min-w-0">
                <div className="text-ops-muted">Night Min</div>
                <div className="font-mono font-semibold text-ops-text">
                  {lga.max_overnight_min_c.toFixed(1)}°C
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 rounded-md border border-ops-border/60 bg-ops-panel px-2 py-1.5">
              <Wind className="h-3.5 w-3.5 shrink-0 text-sky-300" />
              <div className="min-w-0">
                <div className="text-ops-muted">Avg Wind</div>
                <div className="font-mono font-semibold text-ops-text">
                  {avgWind} km/h
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-mono text-ops-muted">
            <span>
              Hours ≥ 35°C:{" "}
              <strong className="text-ops-text">{lga.hours_above_35c}h</strong>
            </span>
            <span>·</span>
            <span>
              ≥ 38°C eff:{" "}
              <strong
                className={
                  lga.effective_hours_above_38c > 0
                    ? "text-orange-300"
                    : "text-ops-text"
                }
              >
                {lga.effective_hours_above_38c}h
              </strong>
            </span>
            <span>·</span>
            <span>
              ≥ 42°C eff:{" "}
              <strong
                className={
                  lga.effective_hours_above_42c > 0
                    ? "text-red-300"
                    : "text-ops-text"
                }
              >
                {lga.effective_hours_above_42c}h
              </strong>
            </span>
          </div>
        </div>

        {/* Score Breakdown Bars */}
        <section className="rounded-xl border border-ops-border bg-ops-bg/75 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              Risk Score Breakdown
            </h3>
            <span className="text-[10px] font-mono text-ops-muted">
              55 / 30 / 15 model
            </span>
          </div>
          <div className="space-y-3">
            {breakdownRows.map((row) => (
              <div key={row.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="truncate text-ops-text">
                    {row.label}{" "}
                    <span className="text-[10px] text-ops-muted">
                      ({row.weight}%)
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-ops-muted">
                    <strong className="text-ops-text">
                      {row.weighted.toFixed(1)}
                    </strong>{" "}
                    pts ({row.score100.toFixed(0)}/100)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-ops-card">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, row.score100))}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 72-Hour Forecast Chart */}
        <section className="rounded-xl border border-ops-border bg-ops-bg/75 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              <Thermometer className="h-3.5 w-3.5 text-amber-300" />
              72h Thermal Profile {isSimulated ? "(Simulated)" : "(Live)"}
            </h3>
            <span className="text-[10px] text-ops-muted">
              Peak Apparent: {lga.peak_apparent_c.toFixed(1)}°C
            </span>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
              >
                <CartesianGrid
                  stroke="#1f2e3d"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                {horizon < 72 && horizonEndLabel && (
                  <ReferenceArea
                    x1={chartData[0]?.label}
                    x2={horizonEndLabel}
                    fill="#334155"
                    fillOpacity={0.2}
                  />
                )}
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#8ea0b5", fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: "#223244" }}
                  interval={11}
                />
                <YAxis
                  domain={[Math.floor(minChartY - 2), Math.ceil(maxChartY + 2)]}
                  tick={{ fill: "#8ea0b5", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  unit="°"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0d151e",
                    borderColor: "#2a3d52",
                    borderRadius: "8px",
                    fontSize: "11px",
                    color: "#e6edf3",
                  }}
                  formatter={(value: number, name: string) => [
                    `${value.toFixed(1)}°C`,
                    name === "airTemp"
                      ? "Air Temp (2m)"
                      : name === "apparentTemp"
                      ? "Apparent Temp"
                      : `Effective (+${lga.canopy_penalty_c.toFixed(1)}°C)`,
                  ]}
                />
                <ReferenceLine
                  y={38}
                  stroke="#d96b27"
                  strokeDasharray="4 4"
                  label={{
                    value: "38°C High",
                    position: "insideTopRight",
                    fill: "#f5ab7d",
                    fontSize: 9,
                  }}
                />
                <ReferenceLine
                  y={42}
                  stroke="#c82d3a"
                  strokeDasharray="4 4"
                  label={{
                    value: "42°C Critical",
                    position: "insideTopRight",
                    fill: "#f79ca5",
                    fontSize: 9,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="airTemp"
                  stroke="#60a5fa"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="apparentTemp"
                  stroke="#fbbf24"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3.5 }}
                />
                {lga.canopy_penalty_c > 0 && (
                  <Line
                    type="monotone"
                    dataKey="effectiveTemp"
                    stroke="#f87171"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                    dot={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10px] text-ops-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#60a5fa]" /> Air Temp
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#fbbf24]" /> Apparent Temp
            </span>
            {lga.canopy_penalty_c > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 border-t border-dashed border-[#f87171]" />{" "}
                Effective (+{lga.canopy_penalty_c.toFixed(1)}°C)
              </span>
            )}
          </div>
        </section>

        {/* Species Presence Counts */}
        <section className="rounded-xl border border-ops-border bg-ops-bg/75 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              ALA Sightings (2020–present)
            </h3>
            <span className="text-[10px] font-mono text-ops-muted">
              {lga.total_sightings.toLocaleString()} total
            </span>
          </div>
          <div className="space-y-1.5">
            {SPECIES_KEYS.map((key) => {
              const cnt = lga.species_counts[key] ?? 0;
              const pct =
                lga.total_sightings > 0
                  ? (cnt / lga.total_sightings) * 100
                  : 0;
              const highlighted = speciesFilter === key;
              return (
                <div
                  key={key}
                  className={`rounded-lg border px-2.5 py-2 ${
                    highlighted
                      ? "border-amber-400/50 bg-amber-500/10"
                      : "border-ops-border/60 bg-ops-panel/70"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium text-ops-text">
                        {SPECIES_LABELS[key]}
                      </span>
                      <span className="ml-1.5 hidden text-[10px] italic text-ops-muted sm:inline">
                        {SPECIES_SCIENTIFIC[key]}
                      </span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-ops-text">
                      {cnt.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ops-card">
                    <div
                      className="h-full rounded-full bg-sky-400/80"
                      style={{ width: `${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] leading-snug text-ops-muted">
            Counts are aggregated to the LGA boundary only. Individual
            threatened-species locations (e.g. Koalas, Flying-fox camps) are
            never transmitted or mapped.
          </p>
        </section>

        {/* Operational Readiness Cue */}
        <section
          className="rounded-xl border p-3.5"
          style={{
            borderColor: `${tierColor}66`,
            backgroundColor: `${tierColor}14`,
          }}
        >
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ops-text">
            <AlertTriangle className="h-3.5 w-3.5" style={{ color: tierColor }} />
            Operational Readiness Cue
          </div>
          <p className="text-xs leading-relaxed text-slate-200">
            {operationalCue}
          </p>
        </section>
      </div>
    </aside>
  );
};
