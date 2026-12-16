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
  { id: 'arctic', name: 'Arctic', bbox: [-180, 66, 180, 88], description: 'Sea-ice marginal zone & halocline' },
  { id: 'global', name: 'Global', bbox: [-180, -80, 180, 80], description: 'Full global domain' },
];

function lonToX(lon: number) {
  return ((lon + 180) / 360) * 360;
}

function latToY(lat: number) {
  return ((90 - lat) / 180) * 160;
}

interface BasinMapProps {
  selectedId: string;
  bbox: [number, number, number, number];
  onSelectBasin: (basin: BasinPreset) => void;
}

export function BasinMap({ selectedId, bbox, onSelectBasin }: BasinMapProps) {
  const [w, s, e, n] = bbox;
  const x = lonToX(Math.max(-180, Math.min(180, w)));
  const x2 = lonToX(Math.max(-180, Math.min(180, e)));
  const y = latToY(Math.max(-90, Math.min(90, n)));
  const y2 = latToY(Math.max(-90, Math.min(90, s)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <svg
        viewBox="0 0 360 160"
        style={{
          width: '100%',
          height: 'auto',
          borderRadius: 8,
          border: '1px solid var(--oc-border)',
          background: 'linear-gradient(180deg, rgba(11,92,122,0.12) 0%, rgba(15,118,110,0.08) 100%)',
        }}
        role="img"
        aria-label="Global Ocean Basin Selector"
      >
        {/* Graticule lines */}
        {[-60, -30, 0, 30, 60].map(lat => (
          <line key={lat} x1={0} y1={latToY(lat)} x2={360} y2={latToY(lat)} stroke="currentColor" strokeOpacity={0.12} strokeWidth={0.6} strokeDasharray={lat === 0 ? undefined : '2 3'} />
        ))}
        {[-120, -60, 0, 60, 120].map(lon => (
          <line key={lon} x1={lonToX(lon)} y1={0} x2={lonToX(lon)} y2={160} stroke="currentColor" strokeOpacity={0.12} strokeWidth={0.6} strokeDasharray="2 3" />
        ))}

        {/* Simplified schematic continental silhouettes */}
        <path d="M25,22 L95,20 L110,45 L88,68 L72,58 L55,66 L48,48 Z" fill="currentColor" fillOpacity={0.16} />
        <path d="M88,75 L128,88 L120,136 L102,146 L90,110 Z" fill="currentColor" fillOpacity={0.16} />
        <path d="M164,26 L210,22 L285,20 L310,42 L285,68 L255,75 L235,62 L212,72 L185,55 L162,48 Z" fill="currentColor" fillOpacity={0.16} />
        <path d="M165,64 L208,68 L216,96 L196,130 L176,125 L162,88 Z" fill="currentColor" fillOpacity={0.16} />
        <path d="M288,96 L326,98 L330,126 L290,122 Z" fill="currentColor" fillOpacity={0.16} />
        <path d="M0,148 L360,148 L360,160 L0,160 Z" fill="currentColor" fillOpacity={0.14} />

        {/* Selected BBox highlight */}
        <rect
          x={Math.min(x, x2)}
          y={Math.min(y, y2)}
          width={Math.max(4, Math.abs(x2 - x))}
          height={Math.max(4, Math.abs(y2 - y))}
          fill="var(--oc-coral)"
          fillOpacity={0.22}
          stroke="var(--oc-coral)"
          strokeWidth={1.3}
          rx={2}
        />

        {/* Clickable basin markers */}
        {DEFAULT_BASINS.filter(b => b.id !== 'global').map(basin => {
          const cx = lonToX((basin.bbox[0] + basin.bbox[2]) / 2);
          const cy = latToY((basin.bbox[1] + basin.bbox[3]) / 2);
          const active = basin.id === selectedId;
          return (
            <g key={basin.id} style={{ cursor: 'pointer' }} onClick={() => onSelectBasin(basin)}>
              <circle cx={cx} cy={cy} r={active ? 5.2 : 3.6} fill={active ? 'var(--oc-coral)' : 'var(--oc-accent)'} stroke="#fff" strokeWidth={1} />
              <title>{`${basin.name}: [${basin.bbox.join(', ')}]`}</title>
            </g>
          );
        })}
      </svg>

      <div className="ocean-row" style={{ gap: 5 }}>
        {DEFAULT_BASINS.map(basin => (
          <button
            key={basin.id}
            type="button"
            className={`ocean-btn ocean-btn-sm ${basin.id === selectedId ? 'ocean-btn-primary' : ''}`}
            onClick={() => onSelectBasin(basin)}
            title={basin.description}
          >
            {basin.name}
          </button>
        ))}
      </div>
    </div>
  );
}
