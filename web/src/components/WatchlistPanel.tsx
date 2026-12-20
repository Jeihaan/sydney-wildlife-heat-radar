import React, { useState } from "react";
import { Check, ClipboardCopy, ChevronRight, MapPin, ShieldCheck } from "lucide-react";
import type {
  HorizonHours,
  LgaProperties,
  Metadata,
  RadarMode,
  RiskTier,
  SpeciesFilter,
} from "../types/radar";
import { TIER_BADGE_CLASSES, TIER_COLORS } from "../lib/scoring";
import { buildShiftBriefMarkdown } from "../lib/shiftBrief";

interface WatchlistPanelProps {
  ranked: LgaProperties[];
  selectedCode: string | null;
  onSelectLga: (lga: LgaProperties) => void;
  mode: RadarMode;
  simOffsetC: number;
  horizon: HorizonHours;
  speciesFilter: SpeciesFilter;
  metadata: Metadata | null;
}

const TIER_ORDER: RiskTier[] = ["Critical", "High", "Elevated", "Low"];

export const WatchlistPanel: React.FC<WatchlistPanelProps> = ({
  ranked,
  selectedCode,
  onSelectLga,
  mode,
  simOffsetC,
  horizon,
  speciesFilter,
  metadata,
}) => {
  const [copied, setCopied] = useState(false);

  const counts: Record<RiskTier, number> = {
    Critical: 0,
    High: 0,
    Elevated: 0,
    Low: 0,
  };
  for (const lga of ranked) counts[lga.risk_tier] += 1;

  const top5 = ranked.slice(0, 5);

  const handleCopyBrief = async () => {
    const md = buildShiftBriefMarkdown({
      ranked,
      mode,
      simOffsetC,
      horizon,
      speciesFilter,
      metadata,
    });
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      // Fallback for older browsers / insecure contexts
      const ta = document.createElement("textarea");
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <aside className="flex w-full flex-col border-b border-ops-border bg-ops-panel/95 lg:h-full lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r">
      {/* Alert tier summary strip */}
      <div className="border-b border-ops-border p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
            Alert Distribution ({ranked.length} LGAs)
          </h2>
          <span className="text-[10px] font-mono text-ops-muted">
            {horizon}h window
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {TIER_ORDER.map((tier) => (
            <div
              key={tier}
              className="rounded-md border border-ops-border/80 bg-ops-bg/70 px-2 py-1.5 text-center"
            >
              <div className="flex items-center justify-center gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: TIER_COLORS[tier] }}
                />
                <span className="text-sm font-semibold tabular-nums text-ops-text">
                  {counts[tier]}
                </span>
              </div>
              <div className="text-[10px] text-ops-muted">{tier}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Top 5 priority watchlist */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ops-text">
            Priority Watchlist (Top 5)
          </h2>
          <span className="text-[10px] text-ops-muted">Click to locate</span>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
          {top5.map((lga, idx) => {
            const isSelected = lga.lga_code_2021 === selectedCode;
            return (
              <button
                key={lga.lga_code_2021}
                type="button"
                onClick={() => onSelectLga(lga)}
                className={`group w-full rounded-lg border p-2.5 text-left transition-all ${
                  isSelected
                    ? "border-amber-400/70 bg-ops-card shadow-md ring-1 ring-amber-400/30"
                    : "border-ops-border bg-ops-bg/65 hover:border-slate-500 hover:bg-ops-card/80"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-semibold text-ops-muted">
                        #{idx + 1}
                      </span>
                      <span className="truncate text-xs font-semibold text-ops-text">
                        {lga.lga_name_2021}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10px] text-ops-muted">
                      <MapPin className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{lga.subregion}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end shrink-0">
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        TIER_BADGE_CLASSES[lga.risk_tier]
                      }`}
                    >
                      {lga.risk_tier}
                    </span>
                    <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-ops-text">
                      {lga.risk_score.toFixed(0)}
                      <span className="text-[10px] font-normal text-ops-muted">
                        /100
                      </span>
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between border-t border-ops-border/60 pt-1.5 text-[10px] text-ops-muted">
                  <div className="flex items-center gap-2.5 font-mono tabular-nums">
                    <span title="Forecast peak air temperature">
                      Air{" "}
                      <strong className="text-ops-text">
                        {lga.peak_temp_c.toFixed(1)}°
                      </strong>
                    </span>
                    <span title="Canopy-adjusted effective microclimate peak">
                      Eff{" "}
                      <strong
                        className={
                          lga.effective_peak_c >= 42
                            ? "text-red-300"
                            : lga.effective_peak_c >= 38
                            ? "text-orange-300"
                            : "text-amber-200"
                        }
                      >
                        {lga.effective_peak_c.toFixed(1)}°
                      </strong>
                    </span>
                    <span title="Estimated urban tree canopy cover">
                      Canopy{" "}
                      <strong className="text-ops-text">
                        {lga.canopy_pct.toFixed(0)}%
                      </strong>
                    </span>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-ops-muted transition-transform group-hover:translate-x-0.5 group-hover:text-amber-300" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Actions footer */}
        <div className="border-t border-ops-border bg-ops-panel p-3 space-y-2">
          <button
            type="button"
            onClick={handleCopyBrief}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
              copied
                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                : "border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Shift Brief Copied!
              </>
            ) : (
              <>
                <ClipboardCopy className="h-3.5 w-3.5" />
                Copy Shift Brief (Markdown)
              </>
            )}
          </button>

          <div className="flex items-start gap-1.5 text-[10px] leading-snug text-ops-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
            <span>
              Sensitive species protection: wildlife counts aggregated to LGA
              boundaries only. No exact coordinates published.
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
};
