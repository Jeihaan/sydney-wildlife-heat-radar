import React from "react";
import { Database, ExternalLink, Scale, ShieldCheck, X } from "lucide-react";
import type { Metadata } from "../types/radar";
import { TIER_COLORS } from "../lib/scoring";

interface MethodologyModalProps {
  open: boolean;
  onClose: () => void;
  metadata: Metadata | null;
}

export const MethodologyModal: React.FC<MethodologyModalProps> = ({
  open,
  onClose,
  metadata,
}) => {
  if (!open) return null;

  const updated = metadata?.generated_at_utc
    ? new Date(metadata.generated_at_utc).toLocaleString("en-AU", {
        timeZone: "Australia/Sydney",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Unknown";

  const sourceList = metadata
    ? [
        metadata.sources.abs,
        metadata.sources.open_meteo,
        metadata.sources.ala,
        metadata.sources.canopy,
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="methodology-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ops-border bg-ops-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-ops-border px-5 py-4">
          <div>
            <h2
              id="methodology-title"
              className="text-base font-semibold text-ops-text"
            >
              Methodology, Governance & Data Provenance
            </h2>
            <p className="mt-0.5 text-xs text-ops-muted">
              Last pipeline refresh:{" "}
              <span className="font-mono text-ops-text">{updated}</span>{" "}
              (Australia/Sydney)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-ops-border bg-ops-card p-1.5 text-ops-muted hover:text-ops-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-slate-200">
          {/* WSU Benchmark Acknowledgement */}
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
            <div className="mb-1 text-xs font-semibold text-amber-200">
              Specialist Benchmark Acknowledgement
            </div>
            <p className="text-slate-200">
              {metadata?.governance.benchmark_acknowledgement ??
                "Western Sydney University's Flying-Fox Heat Stress Forecaster (heatstress.flyingfoxes.info) is the specialist benchmark for flying-fox camps. This prototype explores extending heat-stress triage to broader urban wildlife and tree-canopy microclimates."}{" "}
              <a
                href="https://heatstress.flyingfoxes.info"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-amber-300 underline decoration-amber-400/50 underline-offset-2 hover:text-amber-200"
              >
                heatstress.flyingfoxes.info
                <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>

          {/* Sensitive Species Governance */}
          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Sensitive Species Governance
            </h3>
            <p className="rounded-lg border border-ops-border bg-ops-bg/70 p-3 text-slate-300">
              {metadata?.governance.sensitive_species_rule}
            </p>
          </section>

          {/* Transparent Scoring Formula */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              <Scale className="h-3.5 w-3.5" />
              Deterministic 0–100 Scoring Model (No Black-Box ML)
            </h3>
            <div className="space-y-2 rounded-lg border border-ops-border bg-ops-bg/70 p-3.5 font-mono text-[11px]">
              <div>
                <span className="text-amber-300">canopy_penalty_c</span> =
                0.0°C if canopy ≥ 35%, linear ramp up to +3.0°C if canopy ≤ 15%
              </div>
              <div>
                <span className="text-amber-300">effective_peak_c</span> =
                peak_temp_c + canopy_penalty_c
              </div>
              <div className="border-t border-ops-border/60 pt-2">
                <span className="text-sky-300">risk_score</span> ={" "}
                <strong>0.55</strong> × Thermal + <strong>0.30</strong> ×
                Exposure + <strong>0.15</strong> × CanopyDeficit
              </div>
              <div className="text-[10px] font-sans text-ops-muted">
                • <strong>Thermal (55%):</strong> Effective peak (26°C→0,
                43°C→85+), duration ≥ 38°C / ≥ 42°C effective, overnight minimum
                (20–26°C) & extreme-threshold bonus.
                <br />• <strong>Wildlife Exposure (30%):</strong>{" "}
                Log-normalised ALA occurrence density (records ÷ LGA km²) across
                the selected species filter.
                <br />• <strong>Canopy Deficit (15%):</strong> Inverse of LGA
                urban tree canopy coverage (100 − canopy_pct).
              </div>
              <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 font-sans text-[10px] text-amber-100">
                <strong>Calibration status:</strong>{" "}
                {metadata?.scoring_model.calibration_note ??
                  "Scoring weights are an uncalibrated baseline heuristic ready to be calibrated against historical wildlife rescue call volumes."}
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  ["Low", "0–34", "Normal conditions"],
                  ["Elevated", "35–59", "Early pocket stress"],
                  ["High", "60–79", "Heat stress likely"],
                  ["Critical", "80–100", "Severe mortality risk"],
                ] as const
              ).map(([tier, range, desc]) => (
                <div
                  key={tier}
                  className="rounded-lg border border-ops-border bg-ops-bg/60 p-2"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-ops-text">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: TIER_COLORS[tier] }}
                    />
                    {tier} ({range})
                  </div>
                  <div className="mt-0.5 text-[10px] text-ops-muted">{desc}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Data Sources & Licences */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              <Database className="h-3.5 w-3.5" />
              Live Pipeline Status & Open Licences
            </h3>
            <div className="space-y-1.5">
              {sourceList.map((src) => (
                <div
                  key={src.source}
                  className="flex items-start justify-between gap-3 rounded-lg border border-ops-border bg-ops-bg/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-ops-text">{src.source}</div>
                    {src.aggregation_method && (
                      <div className="text-[10px] text-ops-muted">
                        {src.aggregation_method}
                      </div>
                    )}
                    {src.official_lga_count !== undefined &&
                      src.total_lga_count !== undefined && (
                        <div className="mt-0.5 text-[10px] text-emerald-300/90">
                          {src.official_lga_count} of {src.total_lga_count} LGAs
                          use official NSW SEED 2024/25 data
                          {src.fallback_lgas && src.fallback_lgas.length > 0 && (
                            <span className="text-ops-muted">
                              {" "}
                              ({src.fallback_lgas.length} edge fallback:{" "}
                              {src.fallback_lgas.join(", ")})
                            </span>
                          )}
                        </div>
                      )}
                    {src.file && (
                      <div className="font-mono text-[10px] text-ops-muted">
                        {src.file} (refresh via {src.ingest_helper})
                      </div>
                    )}
                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] text-sky-300 underline decoration-sky-400/40 underline-offset-2 hover:text-sky-200"
                      >
                        Dataset page <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                      src.status === "live" || src.status === "official_seed"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : src.status === "baseline_lookup" ||
                          src.status === "baseline_estimate"
                        ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                        : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {src.status === "official_seed"
                      ? "official SEED"
                      : src.status.replace("_", " ")}
                  </span>
                </div>
              ))}
            </div>

            {metadata?.licences && (
              <div className="mt-3 flex flex-wrap gap-2">
                {metadata.licences.map((lic) => (
                  <a
                    key={lic.name}
                    href={lic.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-ops-border bg-ops-card px-2.5 py-1 text-[10px] text-ops-muted transition hover:border-slate-500 hover:text-ops-text"
                  >
                    <span>
                      {lic.name} ({lic.licence})
                    </span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <p className="text-[10px] text-ops-muted">
            Canopy provenance:{" "}
            <strong className="text-slate-300">
              {metadata?.canopy_source_title ??
                "Greater Sydney Region Tree Canopy 2024/25"}
            </strong>{" "}
            ({metadata?.canopy_official_lga_count ?? 33} of{" "}
            {metadata?.canopy_total_lga_count ?? 35} active LGAs from official
            NSW SEED data via{" "}
            <code className="rounded bg-ops-card px-1 py-0.5 font-mono text-slate-300">
              pipeline/fetch_seed_canopy.py
            </code>
            ; edge LGAs outside the Greater Sydney 2024/25 summary are clearly
            flagged as fallback estimates). Open-Meteo forecasts use the default{" "}
            <code className="rounded bg-ops-card px-1 py-0.5 font-mono text-slate-300">
              best_match
            </code>{" "}
            model. Experimental open-data prototype — not official emergency
            dispatch, BoM warnings, or WIRES advice.
          </p>
        </div>
      </div>
    </div>
  );
};
