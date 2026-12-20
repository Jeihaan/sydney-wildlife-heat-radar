import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import type {
  HorizonHours,
  HourlyProfilesData,
  LgaBaseProperties,
  LgaFeatureCollection,
  LgaProperties,
  Metadata,
  RadarMode,
  SpeciesFilter,
} from "./types/radar";
import { computeSimulatedOffset, scoreAllLgas } from "./lib/scoring";
import { TopControlBar } from "./components/TopControlBar";
import { WatchlistPanel } from "./components/WatchlistPanel";
import { SydneyMap } from "./components/SydneyMap";
import { TriageDrawer } from "./components/TriageDrawer";
import { MethodologyModal } from "./components/MethodologyModal";

function App() {
  const [geoJson, setGeoJson] = useState<LgaFeatureCollection | null>(null);
  const [hourly, setHourly] = useState<HourlyProfilesData | null>(null);
  const [metadata, setMetadata] = useState<Metadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive decision-support state
  const [mode, setMode] = useState<RadarMode>("live");
  const [speciesFilter, setSpeciesFilter] = useState<SpeciesFilter>("all");
  const [horizon, setHorizon] = useState<HorizonHours>(72);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [flyToTrigger, setFlyToTrigger] = useState<{
    code: string;
    bbox: [number, number, number, number];
    ts: number;
  } | null>(null);

  // Load precomputed static assets from `/data/`
  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      try {
        setLoading(true);
        const baseUrl = import.meta.env.BASE_URL;
        const [gjRes, hpRes, metaRes] = await Promise.all([
          fetch(`${baseUrl}data/lga_stress.geojson`),
          fetch(`${baseUrl}data/hourly_profiles.json`),
          fetch(`${baseUrl}data/metadata.json`),
        ]);
        if (!gjRes.ok || !hpRes.ok || !metaRes.ok) {
          throw new Error(
            `Failed to load static pipeline assets (HTTP ${gjRes.status}/${hpRes.status}/${metaRes.status}).`
          );
        }
        const [gjData, hpData, metaData] = (await Promise.all([
          gjRes.json(),
          hpRes.json(),
          metaRes.json(),
        ])) as [LgaFeatureCollection, HourlyProfilesData, Metadata];

        if (!cancelled) {
          setGeoJson(gjData);
          setHourly(hpData);
          setMetadata(metaData);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load data");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadData();
    return () => {
      cancelled = true;
    };
  }, []);

  const baseLgas: LgaBaseProperties[] = useMemo(() => {
    if (!geoJson) return [];
    return geoJson.features.map((f) => f.properties);
  }, [geoJson]);

  const { offsetC: simOffsetC, targetPeakC: simTargetPeakC } = useMemo(
    () => computeSimulatedOffset(baseLgas, hourly, horizon),
    [baseLgas, hourly, horizon]
  );

  const activeOffsetC = mode === "simulate" ? simOffsetC : 0.0;

  const scoredLgas: LgaProperties[] = useMemo(() => {
    if (!hourly || baseLgas.length === 0) return [];
    return scoreAllLgas(baseLgas, hourly, horizon, speciesFilter, activeOffsetC);
  }, [baseLgas, hourly, horizon, speciesFilter, activeOffsetC]);

  const rankedLgas = useMemo(() => {
    return [...scoredLgas].sort((a, b) => b.risk_score - a.risk_score);
  }, [scoredLgas]);

  const selectedLga = useMemo(() => {
    if (!selectedCode) return null;
    return scoredLgas.find((l) => l.lga_code_2021 === selectedCode) ?? null;
  }, [scoredLgas, selectedCode]);

  const handleSelectFromWatchlist = (lga: LgaProperties) => {
    setSelectedCode(lga.lga_code_2021);
    setFlyToTrigger({
      code: lga.lga_code_2021,
      bbox: lga.bbox,
      ts: Date.now(),
    });
  };

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ops-bg text-ops-text">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="mt-3 text-sm font-medium">
          Loading Greater Sydney Wildlife Stress Radar…
        </p>
        <p className="mt-1 text-xs text-ops-muted">
          Fetching ABS boundaries, Open-Meteo forecasts & aggregated ALA counts
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ops-bg px-6 text-center text-ops-text">
        <AlertCircle className="h-9 w-9 text-red-400" />
        <h1 className="mt-3 text-base font-semibold">Unable to Load Radar Data</h1>
        <p className="mt-1 max-w-md text-xs text-ops-muted">{error}</p>
        <p className="mt-3 rounded-lg border border-ops-border bg-ops-panel px-3 py-2 font-mono text-[11px] text-amber-300">
          python pipeline/run_pipeline.py
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-ops-bg text-ops-text">
      <TopControlBar
        mode={mode}
        onModeChange={setMode}
        simOffsetC={simOffsetC}
        simTargetPeakC={simTargetPeakC}
        speciesFilter={speciesFilter}
        onSpeciesChange={setSpeciesFilter}
        horizon={horizon}
        onHorizonChange={setHorizon}
        metadata={metadata}
        onOpenMethodology={() => setMethodologyOpen(true)}
      />

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <WatchlistPanel
          ranked={rankedLgas}
          selectedCode={selectedCode}
          onSelectLga={handleSelectFromWatchlist}
          mode={mode}
          simOffsetC={simOffsetC}
          horizon={horizon}
          speciesFilter={speciesFilter}
          metadata={metadata}
        />

        <section className="relative min-h-[420px] flex-1 overflow-hidden">
          <SydneyMap
            baseGeoJson={geoJson}
            scoredLgas={scoredLgas}
            selectedCode={selectedCode}
            flyToTrigger={flyToTrigger}
            onSelectLga={setSelectedCode}
          />

          <TriageDrawer
            lga={selectedLga}
            onClose={() => setSelectedCode(null)}
            hourly={hourly}
            horizon={horizon}
            speciesFilter={speciesFilter}
            tempOffsetC={activeOffsetC}
            isSimulated={mode === "simulate"}
          />
        </section>
      </main>

      <MethodologyModal
        open={methodologyOpen}
        onClose={() => setMethodologyOpen(false)}
        metadata={metadata}
      />

      {/* Subtle experimental prototype disclaimer footer */}
      <footer className="z-20 border-t border-ops-border/80 bg-ops-bg/95 px-4 py-1 text-center text-[10px] text-ops-muted">
        Experimental open-data prototype — not official emergency dispatch, BoM
        warnings, or WIRES advice. Risk weights are uncalibrated baseline
        heuristics.
      </footer>
    </div>
  );
}

export default App;
