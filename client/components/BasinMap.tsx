import { useEffect, useRef, useState } from 'react';
import { Crosshair, Flame, Layers, Maximize2, Minus, Plus } from 'lucide-react';
import type * as LeafletNS from 'leaflet';

declare function require(id: string): any;

function getLeaflet(): typeof LeafletNS {
  return require('leaflet') as typeof LeafletNS;
}

export interface BasinPreset {
  id: string;
  name: string;
  bbox: [number, number, number, number];
  description: string;
}

export const DEFAULT_BASINS: BasinPreset[] = [
  { id: 'south_china_sea', name: 'South China Sea', bbox: [105, 3, 122, 24], description: 'Monsoon, Kuroshio intrusion & spring warm pool' },
  { id: 'kuroshio', name: 'Kuroshio Ext.', bbox: [125, 22, 155, 40], description: 'Western boundary current & high eddy kinetic energy' },
  { id: 'nino34', name: 'Nino 3.4', bbox: [-170, -5, -120, 5], description: 'Canonical equatorial Pacific ENSO monitoring box' },
  { id: 'bay_of_bengal', name: 'Bay of Bengal', bbox: [80, 5, 96, 22], description: 'Freshwater stratification & barrier layer dynamics' },
  { id: 'north_atlantic', name: 'N. Atlantic', bbox: [-65, 35, -10, 65], description: 'Gulf Stream extension & deep mixed layers' },
  { id: 'southern_ocean', name: 'Southern Ocean', bbox: [-70, -68, 80, -40], description: 'Antarctic Circumpolar Current fronts' },
  { id: 'arctic', name: 'Arctic', bbox: [-180, 66, 180, 84], description: 'Sea-ice marginal zone & halocline' },
  { id: 'global', name: 'Global', bbox: [-180, -75, 180, 75], description: 'Full global domain' },
];

type BasemapId = 'bathymetry' | 'satellite' | 'dark';

interface BasinMapProps {
  selectedId: string;
  bbox: [number, number, number, number];
  onSelectBasin: (basin: BasinPreset) => void;
  onChangeBbox?: (bbox: [number, number, number, number]) => void;
  datasetBounds?: [number, number, number, number] | null;
  argoStation?: { lat: number; lon: number; label?: string } | null;
  height?: number;
}

const TILE_URLS = {
  oceanBase: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
  oceanRef: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}',
  imagery: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  darkBase: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  darkRef: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
  nasaSst: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Surface_Temperature/default/2024-05-01/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png',
};

function clampLat(v: number) {
  return Math.max(-84, Math.min(84, v));
}

function clampLon(v: number) {
  return Math.max(-180, Math.min(180, v));
}

function formatCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const normLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const ew = normLon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(normLon).toFixed(2)}°${ew}`;
}

export function BasinMap({
  selectedId,
  bbox,
  onSelectBasin,
  onChangeBbox,
  datasetBounds,
  argoStation,
  height = 310,
}: BasinMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const layerGroupRef = useRef<{
    base?: LeafletNS.TileLayer;
    ref?: LeafletNS.TileLayer;
    sst?: LeafletNS.TileLayer;
    roi?: LeafletNS.Rectangle;
    dataset?: LeafletNS.Rectangle;
    station?: LeafletNS.Marker;
    basinsLayer?: LeafletNS.LayerGroup;
    drawPreview?: LeafletNS.Rectangle;
  }>({});
  const drawModeRef = useRef(false);
  const drawStartRef = useRef<LeafletNS.LatLng | null>(null);
  const onChangeBboxRef = useRef(onChangeBbox);
  onChangeBboxRef.current = onChangeBbox;

  const [basemap, setBasemap] = useState<BasemapId>('bathymetry');
  const [showSst, setShowSst] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [cursorText, setCursorText] = useState<string>('Move pointer over ocean');

  useEffect(() => {
    drawModeRef.current = drawMode;
    const map = mapRef.current;
    if (!map) return;
    if (drawMode) {
      map.dragging.disable();
      map.boxZoom.disable();
    } else {
      map.dragging.enable();
      map.boxZoom.enable();
      if (layerGroupRef.current.drawPreview) {
        layerGroupRef.current.drawPreview.remove();
        layerGroupRef.current.drawPreview = undefined;
      }
      drawStartRef.current = null;
    }
  }, [drawMode]);

  // Mount Leaflet map once in browser
  useEffect(() => {
    if (typeof window === 'undefined' || !hostRef.current) return;
    const L = getLeaflet();

    const map = L.map(hostRef.current, {
      center: [(bbox[1] + bbox[3]) / 2, (bbox[0] + bbox[2]) / 2],
      zoom: 4,
      minZoom: 1,
      maxZoom: 11,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
    });
    map.attributionControl.setPrefix(false);
    mapRef.current = map;

    const basinsLayer = L.layerGroup().addTo(map);
    layerGroupRef.current.basinsLayer = basinsLayer;

    map.on('mousemove', (ev: LeafletNS.LeafletMouseEvent) => {
      setCursorText(formatCoord(ev.latlng.lat, ev.latlng.lng));
      if (drawModeRef.current && drawStartRef.current) {
        const b = L.latLngBounds(drawStartRef.current, ev.latlng);
        if (!layerGroupRef.current.drawPreview) {
          layerGroupRef.current.drawPreview = L.rectangle(b, {
            color: '#38bdf8',
            weight: 2,
            dashArray: '5 4',
            fillColor: '#38bdf8',
            fillOpacity: 0.16,
          }).addTo(map);
        } else {
          layerGroupRef.current.drawPreview.setBounds(b);
        }
      }
    });

    map.on('mousedown', (ev: LeafletNS.LeafletMouseEvent) => {
      if (!drawModeRef.current) return;
      drawStartRef.current = ev.latlng;
    });

    const finishDraw = (ev: LeafletNS.LeafletMouseEvent) => {
      if (!drawModeRef.current || !drawStartRef.current) return;
      const start = drawStartRef.current;
      const end = ev.latlng;
      drawStartRef.current = null;
      if (layerGroupRef.current.drawPreview) {
        layerGroupRef.current.drawPreview.remove();
        layerGroupRef.current.drawPreview = undefined;
      }
      const w = Number(clampLon(Math.min(start.lng, end.lng)).toFixed(1));
      const e = Number(clampLon(Math.max(start.lng, end.lng)).toFixed(1));
      const s = Number(clampLat(Math.min(start.lat, end.lat)).toFixed(1));
      const n = Number(clampLat(Math.max(start.lat, end.lat)).toFixed(1));
      if (Math.abs(e - w) >= 0.4 && Math.abs(n - s) >= 0.4) {
        onChangeBboxRef.current?.([w, s, e, n]);
      }
      setDrawMode(false);
    };
    map.on('mouseup', finishDraw);

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
      : null;
    ro?.observe(hostRef.current);

    return () => {
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = {};
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync basemap + optional NASA MUR SST satellite overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();

    layerGroupRef.current.base?.remove();
    layerGroupRef.current.ref?.remove();
    layerGroupRef.current.sst?.remove();

    const baseUrl = basemap === 'satellite'
      ? TILE_URLS.imagery
      : basemap === 'dark'
        ? TILE_URLS.darkBase
        : TILE_URLS.oceanBase;

    const refUrl = basemap === 'dark' ? TILE_URLS.darkRef : TILE_URLS.oceanRef;

    const baseLayer = L.tileLayer(baseUrl, {
      maxZoom: 13,
      className: basemap === 'bathymetry' ? 'ocean-tile-bathy' : undefined,
      attribution: basemap === 'dark' ? 'Esri Dark' : 'Esri, GEBCO, NOAA',
    }).addTo(map);
    layerGroupRef.current.base = baseLayer;

    if (showSst) {
      layerGroupRef.current.sst = L.tileLayer(TILE_URLS.nasaSst, {
        maxNativeZoom: 7,
        maxZoom: 13,
        opacity: 0.68,
        attribution: 'NASA GIBS MUR SST',
      }).addTo(map);
    }

    layerGroupRef.current.ref = L.tileLayer(refUrl, {
      maxZoom: 13,
      opacity: basemap === 'bathymetry' ? 0.88 : 0.72,
    }).addTo(map);
  }, [basemap, showSst]);

  // Sync active ROI bbox, basin pins, active NetCDF footprint, and Argo float pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();

    const [w, s, e, n] = bbox;
    const roiBounds: LeafletNS.LatLngBoundsExpression = [[clampLat(s), clampLon(w)], [clampLat(n), clampLon(e)]];

    layerGroupRef.current.roi?.remove();
    layerGroupRef.current.roi = L.rectangle(roiBounds, {
      color: '#38bdf8',
      weight: 2,
      fillColor: '#0ea5e9',
      fillOpacity: 0.14,
      interactive: false,
    }).addTo(map);

    layerGroupRef.current.dataset?.remove();
    if (datasetBounds && datasetBounds[2] > datasetBounds[0] && datasetBounds[3] > datasetBounds[1]) {
      layerGroupRef.current.dataset = L.rectangle(
        [[clampLat(datasetBounds[1]), clampLon(datasetBounds[0])], [clampLat(datasetBounds[3]), clampLon(datasetBounds[2])]],
        { color: '#2dd4bf', weight: 1.8, dashArray: '5 4', fillColor: '#2dd4bf', fillOpacity: 0.08, interactive: false },
      ).addTo(map);
    }

    layerGroupRef.current.station?.remove();
    if (argoStation) {
      const icon = L.divIcon({
        className: 'ocean-argo-pin',
        html: '<span class="ocean-argo-pin-dot"></span>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });
      layerGroupRef.current.station = L.marker([clampLat(argoStation.lat), clampLon(argoStation.lon)], { icon })
        .bindTooltip(argoStation.label || `Station ${argoStation.lat.toFixed(2)}, ${argoStation.lon.toFixed(2)}`, { direction: 'top' })
        .addTo(map);
    }

    const basinsLayer = layerGroupRef.current.basinsLayer;
    if (basinsLayer) {
      basinsLayer.clearLayers();
      for (const b of DEFAULT_BASINS) {
        if (b.id === 'global') continue;
        const active = b.id === selectedId;
        const marker = L.circleMarker([clampLat((b.bbox[1] + b.bbox[3]) / 2), clampLon((b.bbox[0] + b.bbox[2]) / 2)], {
          radius: active ? 6.5 : 4.5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: active ? '#f97316' : '#0ea5e9',
          fillOpacity: 0.95,
        });
        marker.bindTooltip(`${b.name} [${b.bbox.join(', ')}]`, { direction: 'top', opacity: 0.92 });
        marker.on('click', () => onSelectBasin(b));
        marker.addTo(basinsLayer);
      }
    }

    if (selectedId === 'global' || (e - w) >= 320) {
      map.setView([16, 110], 1, { animate: true });
    } else {
      map.flyToBounds(roiBounds, { padding: [24, 24], maxZoom: 5, duration: 0.45 });
    }
  }, [bbox, selectedId, datasetBounds, argoStation, onSelectBasin]);

  function fitActiveRoi() {
    const map = mapRef.current;
    if (!map) return;
    if (selectedId === 'global' || (bbox[2] - bbox[0]) >= 320) {
      map.setView([16, 110], 1, { animate: true });
    } else {
      map.flyToBounds([[clampLat(bbox[1]), clampLon(bbox[0])], [clampLat(bbox[3]), clampLon(bbox[2])]], {
        padding: [24, 24],
        maxZoom: 5,
        duration: 0.35,
      });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        className={`ocean-map-shell ${drawMode ? 'is-drawing' : ''}`}
        style={{ height }}
        role="region"
        aria-label="Interactive Ocean Bathymetry & Basin Map"
      >
        <div ref={hostRef} className="ocean-map-canvas" />

        {/* Top-left coordinate & ROI readout */}
        <div className="ocean-map-hud-tl">
          <span className="ocean-map-chip ocean-mono">
            {cursorText}
          </span>
          {drawMode && (
            <span className="ocean-map-chip is-accent">
              Drag on ocean to set ROI
            </span>
          )}
        </div>

        {/* Top-right layer switcher & Draw ROI */}
        <div className="ocean-map-hud-tr">
          <div className="ocean-map-seg" role="group" aria-label="Ocean Basemap">
            <button type="button" className={basemap === 'bathymetry' ? 'is-active' : ''} onClick={() => setBasemap('bathymetry')} title="Esri / GEBCO / NOAA Ocean Bathymetry">
              <Layers size={11} /> Bathymetry
            </button>
            <button type="button" className={basemap === 'satellite' ? 'is-active' : ''} onClick={() => setBasemap('satellite')} title="World Satellite Imagery">
              Satellite
            </button>
            <button type="button" className={basemap === 'dark' ? 'is-active' : ''} onClick={() => setBasemap('dark')} title="Dark Ocean Canvas">
              Dark
            </button>
          </div>

          <button
            type="button"
            className={`ocean-map-chip-btn ${showSst ? 'is-sst' : ''}`}
            onClick={() => setShowSst(v => !v)}
            title="Toggle NASA GIBS GHRSST MUR Satellite SST layer"
          >
            <Flame size={11} /> NASA SST
          </button>

          {onChangeBbox && (
            <button
              type="button"
              className={`ocean-map-chip-btn ${drawMode ? 'is-active' : ''}`}
              onClick={() => setDrawMode(v => !v)}
              title="Drag a custom bounding box directly on the map"
            >
              <Crosshair size={11} /> {drawMode ? 'Cancel' : 'Draw ROI'}
            </button>
          )}
        </div>

        {/* Bottom-left zoom + fit */}
        <div className="ocean-map-hud-bl">
          <button type="button" className="ocean-map-icon-btn" onClick={() => mapRef.current?.zoomIn()} title="Zoom in" aria-label="Zoom in">
            <Plus size={13} />
          </button>
          <button type="button" className="ocean-map-icon-btn" onClick={() => mapRef.current?.zoomOut()} title="Zoom out" aria-label="Zoom out">
            <Minus size={13} />
          </button>
          <button type="button" className="ocean-map-icon-btn" onClick={fitActiveRoi} title="Fit active ROI" aria-label="Fit active ROI">
            <Maximize2 size={12} />
          </button>
        </div>
      </div>

      {/* Basin quick-jump chips */}
      <div className="ocean-row" style={{ gap: 5 }}>
        {DEFAULT_BASINS.map(basin => (
          <button
            key={basin.id}
            type="button"
            className={`ocean-btn ocean-btn-sm ${basin.id === selectedId ? 'ocean-btn-primary' : ''}`}
            onClick={() => {
              setDrawMode(false);
              onSelectBasin(basin);
            }}
            title={basin.description}
          >
            {basin.name}
          </button>
        ))}
      </div>
    </div>
  );
}
