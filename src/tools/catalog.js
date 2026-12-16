const str = { type: 'string', minLength: 1 };
const num = { type: 'number' };
const int = { type: 'integer', minimum: 0 };
const bool = { type: 'boolean' };
const strArr = { type: 'array', items: str, minItems: 1 };
const bboxProp = {
  type: 'array',
  items: num,
  minItems: 4,
  maxItems: 4,
  description: 'Geographic bounding box [west, south, east, north] in degrees.',
};

export const TOOL_SPECS = {
  health: {
    description: 'Check OceanDSH scientific Python dependencies (xarray, netCDF4, gsw, cmocean, matplotlib, oceangraph).',
    properties: {},
    required: [],
  },
  catalog: {
    description: 'List ocean basin presets (South China Sea, Kuroshio, Nino 3.4, etc.), direct data sources, and curated Argo floats.',
    properties: {},
    required: [],
  },
  sample: {
    description: 'Generate a clearly labeled synthetic South China Sea oceanography benchmark suite (spatial field, Argo profile, 32-yr MHW series, multi-model hindcast).',
    properties: {},
    required: [],
  },
  download: {
    description: 'Download spatio-temporally subsetted NOAA OISST v2.1 (sst, anom, err, ice) or NOAA ERSST v5 (sst, ssta) NetCDF via ERDDAP.',
    properties: {
      dataset: { type: 'string', enum: ['noaa_oisst_v21', 'noaa_ersst_v5'], default: 'noaa_oisst_v21' },
      variable: str,
      bbox: bboxProp,
      start: { ...str, description: 'ISO start date YYYY-MM-DD.' },
      end: { ...str, description: 'ISO end date YYYY-MM-DD.' },
    },
    required: ['variable', 'bbox', 'start', 'end'],
  },
  erddap_search: {
    description: 'Search NOAA CoastWatch ERDDAP live catalog by keyword or ocean variable to discover gridded/tabular datasets.',
    properties: {
      query: str,
      limit: { type: 'integer', minimum: 1, maximum: 40, default: 12 },
    },
    required: ['query'],
  },
  float: {
    description: 'Retrieve an official Argo GDAC core/BGC profile NetCDF file by DAC, WMO float ID, cycle, and mode (D/R/A).',
    properties: {
      dac: str,
      wmo: str,
      cycle: int,
      mode: { type: 'string', enum: ['D', 'R', 'A'], default: 'D' },
    },
    required: ['dac', 'wmo', 'cycle'],
  },
  inspect: {
    description: 'Inspect CF-1.10 metadata, dimensions, coordinates, calendar, vertical coordinate classification (warning on sigma coordinates), and missing statistics.',
    properties: { path: str },
    required: ['path'],
  },
  subset: {
    description: 'Create a lossless geographic, temporal, vertical, and variable subset of a rectilinear NetCDF file without mutating the source.',
    properties: {
      path: str,
      bbox: bboxProp,
      start: str,
      end: str,
      depth_range: { type: 'array', items: num, minItems: 2, maxItems: 2 },
      variables: strArr,
    },
    required: ['path'],
  },
  summary: {
    description: 'Compute cos(latitude)-weighted summary statistics, quantiles, missing counts, and 1D linear trends.',
    properties: {
      path: str,
      variable: str,
      unweighted: bool,
    },
    required: ['path'],
  },
  quality: {
    description: 'Run non-destructive IOOS QARTOD screening (missing, gross range, climatology outlier, spike, flatline, density inversion N^2<0, Argo QC breakdown) and export separate flag NetCDF.',
    properties: {
      path: str,
      variable: str,
      lower: num,
      upper: num,
      spike_sigma: num,
      flatline_n: int,
      export_flagged: bool,
    },
    required: ['path'],
  },
  plot: {
    description: 'Render publication-grade PNG + PDF ocean figures using cmocean colormaps: spatial map, current quiver vectors, vertical cross-section, or time series.',
    properties: {
      path: str,
      kind: { type: 'string', enum: ['map', 'currents', 'section', 'timeseries'], default: 'map' },
      variable: str,
      u_var: str,
      v_var: str,
      bg_var: str,
      cmap: str,
      time_index: int,
      depth_index: int,
      slice_index: int,
      axis: str,
      contours: bool,
    },
    required: ['path'],
  },
  argo: {
    description: 'Compute TEOS-10 hydrographic diagnostics (SA, CT, sigma0, N^2, MLD, ILD, BLT, thermocline, OHC) with strict *_ADJUSTED & *_QC filtering, plus 4-panel profile and T-S isopycnal diagram.',
    properties: {
      path: str,
      profile_index: int,
      allow_raw: bool,
      accepted_qc: strArr,
      ref_pressure_dbar: num,
      density_threshold: num,
      temp_threshold: num,
      plot: bool,
    },
    required: ['path'],
  },
  events: {
    description: 'Detect Hobday (2016/2018) Marine Heatwaves / Cold Spells (Category I-IV), Hypoxia dissolved-oxygen episodes, or threshold exceedance events.',
    properties: {
      path: str,
      variable: str,
      mode: { type: 'string', enum: ['mhw', 'mcs', 'hypoxia', 'threshold'], default: 'mhw' },
      baseline_start: str,
      baseline_end: str,
      percentile: num,
      threshold: num,
      direction: { type: 'string', enum: ['below', 'above'] },
      min_duration: int,
      max_gap: int,
      plot: bool,
    },
    required: ['path'],
  },
  evaluate: {
    description: 'Evaluate multi-model ocean forecasts/hindcasts against observations using common-mask pairing and area weights (Bias, MAE, RMSE, cRMSE, r, ACC, Skill Score) plus polar Taylor Diagram.',
    properties: {
      path: str,
      obs_var: str,
      model_vars: strArr,
      clim_var: str,
      weight_var: str,
      common_mask: bool,
      plot: bool,
    },
    required: ['path', 'obs_var', 'model_vars'],
  },
  code: {
    description: 'Generate runnable Python (xarray/gsw/cmocean) and MATLAB (ncread/gsw) analysis scripts populated for the target dataset, with AST and oceanographic anti-pattern verification.',
    properties: {
      task: { type: 'string', enum: ['inspect', 'plot_sst', 'plot_currents', 'argo_mld_ts', 'mhw_hobday', 'forecast_eval'] },
      path: str,
      variable: str,
      lat_name: str,
      lon_name: str,
      u_var: str,
      v_var: str,
      obs_var: str,
      model_var: str,
      weight_var: str,
    },
    required: ['task'],
  },
  reproduce: {
    description: 'Either structure a published paper method into an explicit JSON run plan (confirmed vs inferred vs open specs) or replay a saved manifest with SHA-256 verification and tolerance check.',
    properties: {
      mode: { type: 'string', enum: ['plan', 'replay'] },
      paper: str,
      dataset: str,
      bbox: bboxProp,
      period: str,
      variables: strArr,
      manifest_path: str,
      metric: str,
      expected: num,
      tolerance: num,
    },
    required: [],
  },
  report: {
    description: 'Verify SHA-256 hashes of pinned run manifests and compile a Markdown + self-contained HTML scientific dossier with figures and citations.',
    properties: {
      manifests: strArr,
      title: str,
      notes: str,
    },
    required: ['manifests'],
  },
  oceangraph: {
    description: 'Bridge to OceanGraph CLI for peer-reviewed paper/news evidence retrieval, status checks, or XiHe forecast NetCDF inspection.',
    properties: {
      mode: { type: 'string', enum: ['status', 'search_papers', 'search_events', 'search_evidence', 'xihe_forecast_inspect'], default: 'status' },
      query: str,
      top_k: int,
      start_date: str,
      end_date: str,
      path: str,
      evidence_path: str,
    },
    required: ['mode'],
  },
};
