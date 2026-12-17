import { useEffect, useRef, useState } from 'react';
import { Crosshair, Flame, Layers, Maximize2, Minus, Plus } from 'lucide-react';
import type * as LeafletNS from 'leaflet';
import type { DiscoveredFloat } from '../state/studioStore';
import { getLocale, Locale, MessageKey, t, useLocale } from '../i18n';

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

export function getBasinLabel(id: string, locale: Locale = getLocale()): string {
  const key = `basin.${id}.name` as MessageKey;
  const localized = t(key, undefined, locale);
  if (localized !== key) return localized;
  return DEFAULT_BASINS.find(b => b.id === id)?.name || id;
}

export function getBasinDesc(id: string, locale: Locale = getLocale()): string {
  const key = `basin.${id}.desc` as MessageKey;
  const localized = t(key, undefined, locale);
  if (localized !== key) return localized;
  return DEFAULT_BASINS.find(b => b.id === id)?.description || '';
}

type BasemapId = 'bathymetry' | 'satellite' | 'dark';

interface BasinMapProps {
  selectedId: string;
  bbox: [number, number, number, number];
  basemap?: BasemapId;
  onChangeBasemap?: (bm: BasemapId) => void;
  nasaSstEnabled?: boolean;
  nasaSstDate?: string;
  onToggleNasaSst?: (enabled: boolean) => void;
  onChangeNasaSstDate?: (date: string) => void;
  overlayUrl?: string;
  overlayBounds?: [number, number, number, number] | null;
  overlayMeta?: { variable?: string; units?: string; vmin?: number; vmax?: number; cmap?: string } | null;
  showOverlay?: boolean;
  overlayOpacity?: number;
  onToggleOverlay?: (show: boolean) => void;
  onChangeOverlayOpacity?: (val: number) => void;
  onSelectBasin: (basin: BasinPreset) => void;
  onChangeBbox?: (bbox: [number, number, number, number]) => void;
  datasetBounds?: [number, number, number, number] | null;
  argoStation?: { lat: number; lon: number; label?: string } | null;
  floats?: DiscoveredFloat[];
  onSelectFloat?: (f: DiscoveredFloat) => void;
  height?: number;
}

const TILE_URLS = {
  oceanBase: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
  oceanRef: 'https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}',
  imagery: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  darkBase: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  darkRef: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
};

function nasaSstUrl(date: string) {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '2024-05-01';
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Surface_Temperature/default/${safeDate}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`;
}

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

const OVERLAY_RAMPS: Record<string, string> = {
  thermal: 'linear-gradient(90deg, #042333, #573b88, #c85258, #f9c74f)',
  haline: 'linear-gradient(90deg, #2a186c, #1f6f8b, #4ec082, #fdef9a)',
  dense: 'linear-gradient(90deg, #e7f0fa, #7ea8be, #4357ad, #29173c)',
  speed: 'linear-gradient(90deg, #f3f7d4, #6ebc5a, #1d745a, #172313)',
  balance: 'linear-gradient(90deg, #1b2d80, #7fb3d5, #f2f2f2, #d46b57, #611216)',
  oxy: 'linear-gradient(90deg, #400505, #d99124, #f5f5f5, #1f5f8b)',
  algae: 'linear-gradient(90deg, #d7f9d1, #5ebc79, #1d6f42, #112a1d)',
  deep: 'linear-gradient(90deg, #fdfdcd, #5ac2a5, #3a6fa1, #28194a)',
};

export function BasinMap({
  selectedId,
  bbox,
  basemap = 'bathymetry',
  onChangeBasemap,
  nasaSstEnabled = false,
  nasaSstDate = '2024-05-01',
  onToggleNasaSst,
  onChangeNasaSstDate,
  overlayUrl = '',
  overlayBounds = null,
  overlayMeta = null,
  showOverlay = true,
  overlayOpacity = 0.72,
  onToggleOverlay,
  onChangeOverlayOpacity,
  onSelectBasin,
  onChangeBbox,
  datasetBounds,
  argoStation,
  floats = [],
  onSelectFloat,
  height = 315,
}: BasinMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const layerGroupRef = useRef<{
    base?: LeafletNS.TileLayer;
    ref?: LeafletNS.TileLayer;
    sst?: LeafletNS.TileLayer;
    offlineGeo?: LeafletNS.GeoJSON;
    raster?: LeafletNS.ImageOverlay;
    roi?: LeafletNS.Rectangle;
    dataset?: LeafletNS.Rectangle;
    station?: LeafletNS.Marker;
    floatsLayer?: LeafletNS.LayerGroup;
    drawPreview?: LeafletNS.Rectangle;
  }>({});
  const drawModeRef = useRef(false);
  const drawStartRef = useRef<LeafletNS.LatLng | null>(null);
  const onChangeBboxRef = useRef(onChangeBbox);
  const onSelectFloatRef = useRef(onSelectFloat);
  onChangeBboxRef.current = onChangeBbox;
  onSelectFloatRef.current = onSelectFloat;

  const locale = useLocale();
  const [localBasemap, setLocalBasemap] = useState<BasemapId>(basemap);
  const [localSst, setLocalSst] = useState(nasaSstEnabled);
  const [localDate, setLocalDate] = useState(nasaSstDate);
  const [drawMode, setDrawMode] = useState(false);
  const [cursorText, setCursorText] = useState<string>('');
  const [isDarkTheme, setIsDarkTheme] = useState(() => (
    typeof document !== 'undefined' && document.body.hasAttribute('data-ds-dark-theme')
  ));
  const darkMapStyleRef = useRef(false);
  darkMapStyleRef.current = (onChangeBasemap ? basemap : localBasemap) === 'dark' || isDarkTheme;

  const activeBasemap = onChangeBasemap ? basemap : localBasemap;
  const activeSst = onToggleNasaSst ? nasaSstEnabled : localSst;
  const activeSstDate = onChangeNasaSstDate ? nasaSstDate : localDate;

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setIsDarkTheme(document.body.hasAttribute('data-ds-dark-theme'));
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
    return () => obs.disconnect();
  }, []);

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

  useEffect(() => {
    if (typeof window === 'undefined' || !hostRef.current) return;
    const L = getLeaflet();

    const map = L.map(hostRef.current, {
      center: [(bbox[1] + bbox[3]) / 2, (bbox[0] + bbox[2]) / 2],
      zoom: 4,
      minZoom: 1,
      maxZoom: 12,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
    });
    map.attributionControl.setPrefix(false);
    mapRef.current = map;

    const coastPane = map.createPane('offlineCoast');
    coastPane.style.zIndex = '150';
    coastPane.style.pointerEvents = 'none';

    layerGroupRef.current.floatsLayer = L.layerGroup().addTo(map);

    let coastCancelled = false;
    void fetch('/api/oceandsh/coastlines')
      .then(r => r.json())
      .then(res => {
        if (coastCancelled || !res?.ok || !res.data || !mapRef.current) return;
        layerGroupRef.current.offlineGeo = L.geoJSON(res.data, {
          pane: 'offlineCoast',
          interactive: false,
          style: darkMapStyleRef.current
            ? { color: '#475569', weight: 1, fillColor: '#1d2836', fillOpacity: 0.96 }
            : { color: '#94a3b8', weight: 1, fillColor: '#e8ece6', fillOpacity: 0.96 },
        }).addTo(map);
      })
      .catch(() => {});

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

    map.on('mouseup', (ev: LeafletNS.LeafletMouseEvent) => {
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
    });

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.invalidateSize({ animate: false }))
      : null;
    ro?.observe(hostRef.current);

    return () => {
      coastCancelled = true;
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = {};
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync Natural Earth landmass contrast with Light/Dark theme & basemap without touching tile layers
  useEffect(() => {
    const darkMapStyle = activeBasemap === 'dark' || isDarkTheme;
    layerGroupRef.current.offlineGeo?.setStyle?.(
      darkMapStyle
        ? { color: '#475569', weight: 1, fillColor: '#1d2836', fillOpacity: 0.96 }
        : { color: '#94a3b8', weight: 1, fillColor: '#e8ece6', fillOpacity: 0.96 },
    );
  }, [activeBasemap, isDarkTheme]);

  // Sync basemap + optional NASA MUR SST satellite overlay (hide incomplete tile grids to eliminate vertical seams)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();

    layerGroupRef.current.base?.remove();
    layerGroupRef.current.ref?.remove();
    layerGroupRef.current.sst?.remove();

    const baseUrl = activeBasemap === 'satellite'
      ? TILE_URLS.imagery
      : activeBasemap === 'dark'
        ? TILE_URLS.darkBase
        : TILE_URLS.oceanBase;
    const refUrl = activeBasemap === 'dark' ? TILE_URLS.darkRef : TILE_URLS.oceanRef;

    let batchErrors = 0;
    const refOpacity = activeBasemap === 'bathymetry' ? 0.88 : 0.72;
    const baseLayer = L.tileLayer(baseUrl, {
      maxZoom: 13,
      opacity: 0,
      className: activeBasemap === 'bathymetry' ? 'ocean-tile-bathy' : undefined,
      attribution: activeBasemap === 'dark' ? 'Esri Dark' : 'Esri, GEBCO, NOAA',
    });
    const refLayer = L.tileLayer(refUrl, {
      maxZoom: 13,
      opacity: 0,
    });

    baseLayer.on('loading', () => { batchErrors = 0; });
    baseLayer.on('tileerror', () => {
      batchErrors += 1;
      baseLayer.setOpacity(0);
      refLayer.setOpacity(0);
    });
    baseLayer.on('load', () => {
      if (batchErrors === 0) {
        baseLayer.setOpacity(1);
        refLayer.setOpacity(refOpacity);
      }
    });

    baseLayer.addTo(map);
    layerGroupRef.current.base = baseLayer;

    if (activeSst) {
      layerGroupRef.current.sst = L.tileLayer(nasaSstUrl(activeSstDate), {
        maxNativeZoom: 7,
        maxZoom: 13,
        opacity: 0.68,
        attribution: 'NASA GIBS MUR SST',
      }).addTo(map);
    }

    refLayer.addTo(map);
    layerGroupRef.current.ref = refLayer;
  }, [activeBasemap, activeSst, activeSstDate]);

  // Sync Active NetCDF raster overlay draped directly on the ocean bathymetry canvas
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();

    layerGroupRef.current.raster?.remove();
    layerGroupRef.current.raster = undefined;
    if (showOverlay && overlayUrl && overlayBounds && overlayBounds[2] > overlayBounds[0] && overlayBounds[3] > overlayBounds[1]) {
      const b: LeafletNS.LatLngBoundsExpression = [
        [clampLat(overlayBounds[1]), clampLon(overlayBounds[0])],
        [clampLat(overlayBounds[3]), clampLon(overlayBounds[2])],
      ];
      layerGroupRef.current.raster = L.imageOverlay(overlayUrl, b, {
        opacity: overlayOpacity,
        interactive: false,
      }).addTo(map);
    }
  }, [overlayUrl, overlayBounds, showOverlay, overlayOpacity]);

  // Sync ROI rectangle, dataset footprint, Argo floats, and station marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();

    const [w, s, e, n] = bbox;
    const spansDateLine = w > e;
    const roiBounds: LeafletNS.LatLngBoundsExpression = spansDateLine
      ? [[clampLat(s), clampLon(w)], [clampLat(n), clampLon(e + 360)]]
      : [[clampLat(s), clampLon(w)], [clampLat(n), clampLon(e)]];

    layerGroupRef.current.roi?.remove();
    layerGroupRef.current.roi = L.rectangle(roiBounds, {
      color: '#38bdf8',
      weight: 2,
      fillColor: '#0ea5e9',
      fillOpacity: 0.1,
      interactive: false,
    }).addTo(map);

    layerGroupRef.current.dataset?.remove();
    if (datasetBounds && datasetBounds[2] > datasetBounds[0] && datasetBounds[3] > datasetBounds[1]) {
      layerGroupRef.current.dataset = L.rectangle(
        [[clampLat(datasetBounds[1]), clampLon(datasetBounds[0])], [clampLat(datasetBounds[3]), clampLon(datasetBounds[2])]],
        { color: '#2dd4bf', weight: 1.8, dashArray: '5 4', fillColor: '#2dd4bf', fillOpacity: 0.05, interactive: false },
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
        .bindTooltip(argoStation.label || `${t('map.argoStation')} ${argoStation.lat.toFixed(2)}, ${argoStation.lon.toFixed(2)}`, { direction: 'top' })
        .addTo(map);
    }

    const flLayer = layerGroupRef.current.floatsLayer;
    if (flLayer) {
      flLayer.clearLayers();
      for (const fl of floats) {
        if (!Number.isFinite(fl.lat) || !Number.isFinite(fl.lon)) continue;
        const m = L.circleMarker([clampLat(fl.lat), clampLon(fl.lon)], {
          radius: 5.5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: '#f97316',
          fillOpacity: 0.95,
        });
        m.bindTooltip(`Argo WMO ${fl.wmo} (#${fl.cycle}) · ${t('map.clickAnalyze')}`, { direction: 'top' });
        m.on('click', () => onSelectFloatRef.current?.(fl));
        m.addTo(flLayer);
      }
    }

    if (selectedId === 'global' || (!spansDateLine && e - w >= 320)) {
      map.setView([16, 110], 1, { animate: true });
    } else {
      map.flyToBounds(roiBounds, { padding: [22, 22], maxZoom: 8, duration: 0.45 });
    }
  }, [bbox, selectedId, datasetBounds, argoStation, floats]);

  function fitActiveRoi() {
    const map = mapRef.current;
    if (!map) return;
    if (selectedId === 'global' || (bbox[2] - bbox[0]) >= 320) {
      map.setView([16, 110], 1, { animate: true });
    } else {
      const spansDateLine = bbox[0] > bbox[2];
      const b: LeafletNS.LatLngBoundsExpression = spansDateLine
        ? [[clampLat(bbox[1]), clampLon(bbox[0])], [clampLat(bbox[3]), clampLon(bbox[2] + 360)]]
        : [[clampLat(bbox[1]), clampLon(bbox[0])], [clampLat(bbox[3]), clampLon(bbox[2])]];
      map.flyToBounds(b, { padding: [22, 22], maxZoom: 8, duration: 0.35 });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        className={`ocean-map-shell ${drawMode ? 'is-drawing' : ''} ${activeBasemap === 'dark' || isDarkTheme ? 'is-dark-map' : ''}`}
        style={{ height }}
        role="region"
        aria-label={t('map.aria', undefined, locale)}
      >
        <div ref={hostRef} className="ocean-map-canvas" />

        {/* Top-left basemap switcher & layers */}
        <div className="ocean-map-hud-tl" style={{ pointerEvents: 'auto' }}>
          <div className="ocean-map-seg" role="group" aria-label={t('map.basemapAria', undefined, locale)}>
            <button
              type="button"
              className={activeBasemap === 'bathymetry' ? 'is-active' : ''}
              onClick={() => (onChangeBasemap ? onChangeBasemap('bathymetry') : setLocalBasemap('bathymetry'))}
              title={t('map.bathymetryTitle', undefined, locale)}
            >
              <Layers size={11} /> {t('map.bathymetry', undefined, locale)}
            </button>
            <button
              type="button"
              className={activeBasemap === 'satellite' ? 'is-active' : ''}
              onClick={() => (onChangeBasemap ? onChangeBasemap('satellite') : setLocalBasemap('satellite'))}
              title={t('map.satelliteTitle', undefined, locale)}
            >
              {t('map.satellite', undefined, locale)}
            </button>
            <button
              type="button"
              className={activeBasemap === 'dark' ? 'is-active' : ''}
              onClick={() => (onChangeBasemap ? onChangeBasemap('dark') : setLocalBasemap('dark'))}
              title={t('map.darkTitle', undefined, locale)}
            >
              {t('map.dark', undefined, locale)}
            </button>
          </div>
        </div>

        {/* Top-right NASA SST & Draw ROI */}
        <div className="ocean-map-hud-tr">
          <button
            type="button"
            className={`ocean-map-chip-btn ${activeSst ? 'is-sst' : ''}`}
            onClick={() => (onToggleNasaSst ? onToggleNasaSst(!activeSst) : setLocalSst(v => !v))}
            title={t('map.nasaSstTitle', undefined, locale)}
          >
            <Flame size={11} /> {t('map.nasaSst', undefined, locale)}
          </button>

          {onChangeBbox && (
            <button
              type="button"
              className={`ocean-map-chip-btn ${drawMode ? 'is-active' : ''}`}
              onClick={() => setDrawMode(v => !v)}
              title={t('map.drawTitle', undefined, locale)}
            >
              <Crosshair size={11} /> {drawMode ? t('map.cancelDraw', undefined, locale) : t('map.drawRoi', undefined, locale)}
            </button>
          )}
        </div>

        {/* Bottom-left zoom + live coordinate pill */}
        <div className="ocean-map-hud-bl">
          <button type="button" className="ocean-map-icon-btn" onClick={() => mapRef.current?.zoomIn()} title={t('map.zoomIn', undefined, locale)} aria-label={t('map.zoomIn', undefined, locale)}>
            <Plus size={13} />
          </button>
          <button type="button" className="ocean-map-icon-btn" onClick={() => mapRef.current?.zoomOut()} title={t('map.zoomOut', undefined, locale)} aria-label={t('map.zoomOut', undefined, locale)}>
            <Minus size={13} />
          </button>
          <button type="button" className="ocean-map-icon-btn" onClick={fitActiveRoi} title={t('map.fitRoi', undefined, locale)} aria-label={t('map.fitRoi', undefined, locale)}>
            <Maximize2 size={12} />
          </button>
          <span className="ocean-map-chip ocean-mono">{cursorText || t('map.hoverHint', undefined, locale)}</span>
          {drawMode && <span className="ocean-map-chip is-accent">{t('map.dragHint', undefined, locale)}</span>}
        </div>
      </div>

      {/* Optional NASA SST Date + Colorbar OR Active NetCDF Raster Blend Strip */}
      {activeSst && (
        <div className="ocean-map-legend-bar">
          <div className="ocean-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <span className="ocean-muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{t('map.murLabel', undefined, locale)}</span>
            <input
              type="date"
              className="ocean-input ocean-input-compact"
              value={activeSstDate}
              max="2026-12-31"
              min="2002-06-01"
              onChange={e => (onChangeNasaSstDate ? onChangeNasaSstDate(e.target.value) : setLocalDate(e.target.value))}
              aria-label="NASA MUR SST Date"
            />
          </div>
          <div className="ocean-sst-legend">
            <span className="ocean-mono">-2°C</span>
            <span className="ocean-sst-ramp" />
            <span className="ocean-mono">32°C</span>
          </div>
        </div>
      )}

      {overlayUrl && overlayBounds && (
        <div className="ocean-map-legend-bar">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showOverlay}
              onChange={e => onToggleOverlay?.(e.target.checked)}
            />
            {t('map.drapeField', undefined, locale)}{overlayMeta?.variable ? ` (${overlayMeta.variable})` : ''}
          </label>
          {showOverlay && (
            <div className="ocean-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              {overlayMeta && Number.isFinite(overlayMeta.vmin) && Number.isFinite(overlayMeta.vmax) && (
                <div className="ocean-sst-legend">
                  <span className="ocean-mono">{Number(overlayMeta.vmin).toFixed(2)}</span>
                  <span
                    className="ocean-sst-ramp"
                    style={{ background: OVERLAY_RAMPS[overlayMeta.cmap || 'thermal'] || OVERLAY_RAMPS.thermal }}
                  />
                  <span className="ocean-mono">
                    {Number(overlayMeta.vmax).toFixed(2)}{overlayMeta.units ? ` ${overlayMeta.units}` : ''}
                  </span>
                </div>
              )}
              <div className="ocean-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                <span className="ocean-muted" style={{ fontSize: 11 }}>{t('map.opacity', undefined, locale)}</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={overlayOpacity}
                  onChange={e => onChangeOverlayOpacity?.(Number(e.target.value))}
                  style={{ width: 80 }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Basin quick-jump chips (fits single row cleanly at companion sidebar widths) */}
      <div style={{ display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', gap: 4, scrollbarWidth: 'none', paddingBottom: 1 }}>
        {DEFAULT_BASINS.map(basin => (
          <button
            key={basin.id}
            type="button"
            className={`ocean-btn ocean-btn-sm ${basin.id === selectedId ? 'ocean-btn-primary' : ''}`}
            style={{ flexShrink: 0, padding: '0 7px', fontSize: 11 }}
            onClick={() => {
              setDrawMode(false);
              onSelectBasin(basin);
            }}
            title={getBasinDesc(basin.id, locale)}
          >
            {getBasinLabel(basin.id, locale)}
          </button>
        ))}
      </div>
    </div>
  );
}
