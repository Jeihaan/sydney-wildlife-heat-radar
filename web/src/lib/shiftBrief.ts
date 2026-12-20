import type {
  HorizonHours,
  LgaProperties,
  Metadata,
  RadarMode,
  SpeciesFilter,
} from "../types/radar";
import { SPECIES_LABELS } from "./scoring";

export function buildShiftBriefMarkdown(opts: {
  ranked: LgaProperties[];
  mode: RadarMode;
  simOffsetC: number;
  horizon: HorizonHours;
  speciesFilter: SpeciesFilter;
  metadata: Metadata | null;
}): string {
  const { ranked, mode, simOffsetC, horizon, speciesFilter, metadata } = opts;
  const top5 = ranked.slice(0, 5);
  const counts = { Critical: 0, High: 0, Elevated: 0, Low: 0 };
  for (const r of ranked) counts[r.risk_tier] += 1;

  const modeLabel =
    mode === "simulate"
      ? `SIMULATED EXTREME HEATWAVE (+${simOffsetC.toFixed(1)}°C offset)`
      : "Live Open-Meteo Forecast";

  const updated = metadata?.generated_at_utc
    ? new Date(metadata.generated_at_utc).toLocaleString("en-AU", {
        timeZone: "Australia/Sydney",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " AEDT/AEST"
    : "Unknown";

  const lines: string[] = [
    `# Sydney Wildlife Heat-Stress Shift Brief`,
    `**Mode:** ${modeLabel}  `,
    `**Window:** Next ${horizon}h | **Species Filter:** ${SPECIES_LABELS[speciesFilter]}  `,
    `**Data Refreshed:** ${updated}  `,
    `**Alert Counts (${ranked.length} LGAs):** ${counts.Critical} Critical · ${counts.High} High · ${counts.Elevated} Elevated · ${counts.Low} Low`,
    ``,
    `## Top 5 Priority LGAs`,
  ];

  top5.forEach((lga, idx) => {
    lines.push(
      `${idx + 1}. **${lga.lga_name_2021}** — **${lga.risk_tier} (${lga.risk_score.toFixed(0)}/100)** | Air peak ${lga.peak_temp_c.toFixed(1)}°C · Effective peak ${lga.effective_peak_c.toFixed(1)}°C (+${lga.canopy_penalty_c.toFixed(1)}°C canopy uplift) | ${lga.effective_hours_above_38c}h ≥ 38°C eff. | Canopy ${lga.canopy_pct.toFixed(0)}%`,
      `   > ${lga.triage_summary}`
    );
  });

  lines.push(
    ``,
    `---`,
    `_Sensitive species governance: ALA sightings (2020–present) aggregated strictly to LGA polygons; no exact threatened-species coordinates published. For specialist flying-fox camp alerts, cross-check WSU's heatstress.flyingfoxes.info._`
  );

  return lines.join("\n");
}
