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
  return ((90 - lat) / 180) * 168;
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
        viewBox="0 0 360 168"
        style={{
          width: '100%',
          height: 'auto',
          borderRadius: 8,
          border: '1px solid var(--oc-border)',
          background: 'linear-gradient(180deg, rgba(11,92,122,0.13) 0%, rgba(15,118,110,0.08) 100%)',
        }}
        role="img"
        aria-label="Global Ocean Basin Selector"
      >
        {/* Graticule */}
        {[-60, -30, 0, 30, 60].map(lat => (
          <line key={lat} x1={0} y1={latToY(lat)} x2={360} y2={latToY(lat)} stroke="currentColor" strokeOpacity={lat === 0 ? 0.2 : 0.1} strokeWidth={0.6} strokeDasharray={lat === 0 ? undefined : '2 3'} />
        ))}
        {[-120, -60, 0, 60, 120].map(lon => (
          <line key={lon} x1={lonToX(lon)} y1={0} x2={lonToX(lon)} y2={168} stroke="currentColor" strokeOpacity={lon === 0 ? 0.18 : 0.1} strokeWidth={0.6} strokeDasharray="2 3" />
        ))}

        {/* Stylized world continents (North/South America, Greenland, Eurasia, Africa, Maritime Continent, Japan, Australia, Antarctica) */}
        <g fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeOpacity={0.16} strokeWidth={0.45} strokeLinejoin="round">
          {/* North America */}
          <path d="M18,24 L42,16 L76,14 L106,20 L118,30 L108,42 L94,48 L88,62 L78,66 L72,76 L62,72 L52,58 L38,44 L22,35 Z" />
          {/* Greenland */}
          <path d="M126,10 L152,10 L156,22 L140,30 L128,22 Z" />
          {/* South America */}
          <path d="M88,78 L108,76 L126,88 L128,104 L115,126 L104,145 L97,145 L96,120 L86,98 Z" />
          {/* Europe & Asia */}
          <path d="M168,46 L170,30 L186,20 L218,16 L264,14 L318,18 L340,26 L326,38 L308,48 L296,62 L288,74 L276,72 L264,82 L252,74 L240,80 L226,68 L210,68 L194,54 L176,54 Z" />
          {/* Africa */}
          <path d="M166,56 L192,56 L208,66 L218,82 L208,104 L196,126 L184,126 L176,102 L166,86 L160,72 Z" />
          {/* Japan */}
          <path d="M312,42 L318,38 L322,46 L314,52 Z" />
          {/* Maritime Continent (Sumatra/Borneo/New Guinea) */}
          <path d="M276,84 L288,88 L286,94 L274,90 Z M292,82 L302,82 L302,90 L292,90 Z M312,86 L328,90 L326,95 L312,92 Z" />
          {/* Australia */}
          <path d="M294,104 L318,100 L334,110 L330,126 L310,128 L294,118 Z" />
          {/* Antarctica */}
          <path d="M0,156 L360,156 L360,168 L0,168 Z" />
        </g>

        {/* Subtle coordinate labels */}
        <g fill="currentColor" fillOpacity={0.45} fontSize="6.2" fontFamily="monospace">
          <text x="4" y={latToY(60) - 2}>60N</text>
          <text x="4" y={latToY(0) - 2}>EQ</text>
          <text x="4" y={latToY(-60) - 2}>60S</text>
          <text x={lonToX(-120) + 2} y="152">120W</text>
          <text x={lonToX(0) + 2} y="152">0</text>
          <text x={lonToX(120) + 2} y="152">120E</text>
        </g>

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
