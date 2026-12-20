import React, { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { Map as MapLibreMap, Popup } from "maplibre-gl";
import type { LgaFeatureCollection, LgaProperties, RiskTier } from "../types/radar";
import { TIER_COLORS } from "../lib/scoring";

interface SydneyMapProps {
  baseGeoJson: LgaFeatureCollection | null;
  scoredLgas: LgaProperties[];
  selectedCode: string | null;
  flyToTrigger: { code: string; bbox: [number, number, number, number]; ts: number } | null;
  onSelectLga: (code: string) => void;
}

const DARK_MATTER_STYLE =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const POSITRON_STYLE =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

const SYDNEY_CENTER: [number, number] = [150.98, -33.83];
const SYDNEY_ZOOM = 9.25;

const SOURCE_ID = "sydney-lgas";
const FILL_LAYER_ID = "lga-fill";
const LINE_LAYER_ID = "lga-outline";
const SELECTED_LINE_ID = "lga-selected";
const HOVER_LINE_ID = "lga-hover";

const TIER_LEGEND: Array<{ tier: RiskTier; range: string }> = [
  { tier: "Low", range: "0–34" },
  { tier: "Elevated", range: "35–59" },
  { tier: "High", range: "60–79" },
  { tier: "Critical", range: "80–100" },
];

export const SydneyMap: React.FC<SydneyMapProps> = ({
  baseGeoJson,
  scoredLgas,
  selectedCode,
  flyToTrigger,
  onSelectLga,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const hoveredCodeRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectLga);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<"dark" | "light">("dark");

  onSelectRef.current = onSelectLga;

  // Merge live computed properties back into GeoJSON features
  const mergedGeoJson = useMemo(() => {
    if (!baseGeoJson) return null;
    const byCode = new Map<string, LgaProperties>();
    for (const lga of scoredLgas) byCode.set(lga.lga_code_2021, lga);

    return {
      type: "FeatureCollection" as const,
      features: baseGeoJson.features.map((ft) => {
        const updated = byCode.get(ft.properties.lga_code_2021);
        return {
          type: "Feature" as const,
          geometry: ft.geometry,
          properties: updated ?? ft.properties,
        };
      }),
    };
  }, [baseGeoJson, scoredLgas]);

  const mergedRef = useRef(mergedGeoJson);
  mergedRef.current = mergedGeoJson;

  // Add/re-add data layers (used on initial load and basemap style switch)
  const ensureDataLayers = (map: MapLibreMap) => {
    const data = mergedRef.current;
    if (!data) return;

    if (!map.getSource(SOURCE_ID)) {
      map.addSource(SOURCE_ID, {
        type: "geojson",
        data: data as unknown as GeoJSON.FeatureCollection,
        promoteId: "lga_code_2021",
      });
    } else {
      (map.getSource(SOURCE_ID) as maplibregl.GeoJSONSource).setData(
        data as unknown as GeoJSON.FeatureCollection
      );
    }

    if (!map.getLayer(FILL_LAYER_ID)) {
      map.addLayer({
        id: FILL_LAYER_ID,
        type: "fill",
        source: SOURCE_ID,
        paint: {
          "fill-color": [
            "match",
            ["get", "risk_tier"],
            "Critical",
            TIER_COLORS.Critical,
            "High",
            TIER_COLORS.High,
            "Elevated",
            TIER_COLORS.Elevated,
            "Low",
            TIER_COLORS.Low,
            "#475569",
          ],
          "fill-opacity": 0.68,
        },
      });
    }

    if (!map.getLayer(LINE_LAYER_ID)) {
      map.addLayer({
        id: LINE_LAYER_ID,
        type: "line",
        source: SOURCE_ID,
        paint: {
          "line-color": basemap === "dark" ? "#0f172a" : "#334155",
          "line-width": 1.1,
          "line-opacity": 0.85,
        },
      });
    }

    if (!map.getLayer(HOVER_LINE_ID)) {
      map.addLayer({
        id: HOVER_LINE_ID,
        type: "line",
        source: SOURCE_ID,
        filter: ["==", ["get", "lga_code_2021"], ""],
        paint: {
          "line-color": "#fde68a",
          "line-width": 2.2,
          "line-opacity": 0.95,
        },
      });
    }

    if (!map.getLayer(SELECTED_LINE_ID)) {
      map.addLayer({
        id: SELECTED_LINE_ID,
        type: "line",
        source: SOURCE_ID,
        filter: ["==", ["get", "lga_code_2021"], selectedCode ?? ""],
        paint: {
          "line-color": "#ffffff",
          "line-width": 3.0,
          "line-opacity": 1.0,
        },
      });
    }
  };

  // Initialise MapLibre instance once (gracefully handle browsers without WebGL)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: DARK_MATTER_STYLE,
        center: SYDNEY_CENTER,
        zoom: SYDNEY_ZOOM,
        minZoom: 7.5,
        maxZoom: 13.5,
        attributionControl: { compact: true },
      });
    } catch (err) {
      setMapError(
        err instanceof Error
          ? err.message
          : "WebGL could not be initialized in this browser."
      );
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      maxWidth: "260px",
    });
    popupRef.current = popup;

    map.on("load", () => {
      ensureDataLayers(map);
      setMapReady(true);
    });

    map.on("style.load", () => {
      if (mergedRef.current) {
        ensureDataLayers(map);
      }
    });

    map.on("mousemove", FILL_LAYER_ID, (e) => {
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features?.[0];
      if (!feat || !feat.properties) return;

      const props = feat.properties;
      const code = String(props.lga_code_2021 ?? "");
      if (hoveredCodeRef.current !== code) {
        hoveredCodeRef.current = code;
        if (map.getLayer(HOVER_LINE_ID)) {
          map.setFilter(HOVER_LINE_ID, ["==", ["get", "lga_code_2021"], code]);
        }
      }

      const tier = String(props.risk_tier ?? "Low") as RiskTier;
      const color = TIER_COLORS[tier] ?? "#94a3b8";
      const airPeak = Number(props.peak_temp_c ?? 0).toFixed(1);
      const effPeak = Number(props.effective_peak_c ?? 0).toFixed(1);
      const score = Number(props.risk_score ?? 0).toFixed(0);
      const canopy = Number(props.canopy_pct ?? 0).toFixed(0);

      popup
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-family:Inter,sans-serif;min-width:175px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;">
              <strong style="font-size:12px;color:#f1f5f9;">${props.lga_name_2021}</strong>
              <span style="font-size:10px;font-weight:700;color:${color};text-transform:uppercase;">${tier}</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:11px;color:#cbd5e1;font-variant-numeric:tabular-nums;">
              <div>Score: <strong style="color:#fff;">${score}/100</strong></div>
              <div>Canopy: <strong style="color:#fff;">${canopy}%</strong></div>
              <div>Air Peak: <strong style="color:#93c5fd;">${airPeak}°C</strong></div>
              <div>Effective: <strong style="color:#fcd34d;">${effPeak}°C</strong></div>
            </div>
            <div style="margin-top:5px;font-size:10px;color:#94a3b8;">Click polygon for 72h triage</div>
          </div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", FILL_LAYER_ID, () => {
      map.getCanvas().style.cursor = "";
      hoveredCodeRef.current = null;
      if (map.getLayer(HOVER_LINE_ID)) {
        map.setFilter(HOVER_LINE_ID, ["==", ["get", "lga_code_2021"], ""]);
      }
      popup.remove();
    });

    map.on("click", FILL_LAYER_ID, (e) => {
      const code = e.features?.[0]?.properties?.lga_code_2021;
      if (code) onSelectRef.current(String(code));
    });

    mapRef.current = map;

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update GeoJSON data whenever scores/filters/mode change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !mergedGeoJson) return;
    ensureDataLayers(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mergedGeoJson, mapReady]);

  // Update selected outline filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer(SELECTED_LINE_ID)) return;
    map.setFilter(SELECTED_LINE_ID, [
      "==",
      ["get", "lga_code_2021"],
      selectedCode ?? "",
    ]);
  }, [selectedCode, mapReady]);

  // Fly to selected LGA when triggered from the Priority Watchlist
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTrigger) return;
    const [minLng, minLat, maxLng, maxLat] = flyToTrigger.bbox;
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      {
        padding: { top: 64, bottom: 64, left: 64, right: 420 },
        maxZoom: 11.4,
        duration: 750,
      }
    );
  }, [flyToTrigger]);

  // Basemap switch handler
  const toggleBasemap = () => {
    const next = basemap === "dark" ? "light" : "dark";
    setBasemap(next);
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(next === "dark" ? DARK_MATTER_STYLE : POSITRON_STYLE);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0c131c]">
      <div ref={containerRef} className="h-full w-full" />

      {mapError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-ops-bg/95 px-6 text-center">
          <p className="text-sm font-semibold text-amber-200">
            Interactive 3D/WebGL map unavailable in this browser
          </p>
          <p className="mt-1.5 max-w-md text-xs text-ops-muted">
            Enable hardware acceleration / WebGL in your browser settings (or
            open this link in Chrome, Safari, or Firefox directly) to view the
            MapLibre choropleth. All triage controls, the Priority Watchlist,
            72h charts, and the Heatwave Simulator remain fully usable.
          </p>
          <p className="mt-2 max-w-md truncate font-mono text-[10px] text-slate-500">
            {mapError}
          </p>
        </div>
      )}

      {/* Top-right compact basemap toggle (shifts left when drawer open) */}
      <div
        className={`absolute top-3 z-10 flex items-center gap-1.5 transition-all duration-200 ${
          selectedCode ? "right-3 md:right-[29rem]" : "right-3"
        }`}
      >
        <button
          type="button"
          onClick={toggleBasemap}
          className="rounded-lg border border-ops-border bg-ops-panel/90 px-2.5 py-1.5 text-[11px] font-medium text-ops-text shadow-lg backdrop-blur hover:border-slate-500"
          title="Switch basemap style"
        >
          {basemap === "dark" ? "Light Basemap" : "Dark Basemap"}
        </button>
        <button
          type="button"
          onClick={() =>
            mapRef.current?.flyTo({
              center: SYDNEY_CENTER,
              zoom: SYDNEY_ZOOM,
              duration: 600,
            })
          }
          className="rounded-lg border border-ops-border bg-ops-panel/90 px-2.5 py-1.5 text-[11px] font-medium text-ops-muted shadow-lg backdrop-blur hover:border-slate-500 hover:text-ops-text"
        >
          Reset View
        </button>
      </div>

      {/* Floating Legend */}
      <div className="pointer-events-none absolute bottom-6 left-12 z-10 rounded-xl border border-ops-border bg-ops-panel/90 px-3 py-2.5 shadow-xl backdrop-blur-md">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ops-muted">
          Wildlife Heat-Stress Risk Tier
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {TIER_LEGEND.map(({ tier, range }) => (
            <div key={tier} className="flex items-center gap-1.5 text-[11px]">
              <span
                className="h-3 w-3 rounded-sm border border-white/15"
                style={{ backgroundColor: TIER_COLORS[tier] }}
              />
              <span className="font-medium text-ops-text">{tier}</span>
              <span className="font-mono text-[10px] text-ops-muted">
                {range}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
