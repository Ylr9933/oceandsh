# Scientific Methods & Operating Limits

OceanDSH prioritizes scientific transparency over silent heuristics. Key standards and boundaries are documented below.

## 1. CF-1.10 NetCDF Semantics (`data/inspect.py`)
- Coordinate discovery uses CF attributes and common coordinate names. Check the reported units, calendar and axis names before analysis.
- Vertical axes are classified into `z_depth`, `pressure_dbar`, `sigma_terrain_following`, or `surface_or_unknown`. Terrain-following `sigma` levels raise an explicit warning because they cannot be interpreted as meters without bathymetry and stretching parameters.
- Non-standard calendars (`360_day`, `365_day`, `noleap`) are surfaced explicitly.
- Rectilinear bbox subsetting (`data/subset.py`) rejects `curvilinear_2d` grids rather than slicing incorrect geographic indices.

## 2. IOOS QARTOD Quality Control (`science/qc.py`)
- Input files remain **strictly immutable**.
- Screening produces separate QARTOD flags (`1=PASS`, `3=SUSPECT`, `4=FAIL`, `9=MISSING`) covering missing/NaN values, physical gross range, robust climatological outliers (`4.5 * MAD`), neighbor spikes, 1D flat-line runs, and TEOS-10 hydrostatic density inversions (`N^2 < -1e-6 s^-2`).

## 3. TEOS-10 Hydrography (`science/argo.py`)
- Powered by the official `gsw` package: computes Absolute Salinity `SA`, Conservative Temperature `CT`, potential density anomaly `sigma0`, buoyancy frequency squared `N^2`, dynamic height anomaly, and upper ocean heat content (`0-300 m`, `0-700 m`).
- Adjusted measurements are preferred. Raw values require explicit `allow_raw=true`. Available QC flags are filtered to `1` and `2` by default. Missing flags produce warnings. Station coordinates are required.
- Mixed Layer Depth (`MLD`) uses a density threshold `Delta sigma0 = 0.03 kg/m^3` relative to `10 dbar`. Isothermal Layer Depth (`ILD`) uses `Delta CT = 0.2 deg C`. Reference values and threshold crossings are linearly interpolated. Unreached thresholds yield flagged lower bounds. Barrier layer thickness is `max(0, ILD - MLD)` when both crossings are observed and unavailable otherwise.

## 4. Ocean Extremes (`science/extremes.py`)
- **Marine Heatwaves / Cold Spells**: Implements Hobday et al. (2016, 2018) day-of-year seasonal climatology (11-day centered window, 31-day circular smooth), 90th/10th percentile threshold, minimum 5-day duration, 2-day gap merging, and Category I–IV classification.
- **Baseline Integrity**: When a dataset spans fewer than 30 years, OceanDSH emits a mandatory warning so short-baseline threshold exceedances are never misrepresented as full 30-year Hobday climatologies.
- **Hypoxia**: Supports dissolved oxygen screening (`< 2.0 mg/L` hypoxic, `< 0.5 mg/L` severe, `< 0.1 mg/L` anoxic) when units are verified.

Daily event detection rejects gaps and duplicate times. February 29 uses the mean of the surrounding seasonal values. The duration filter precedes gap merging. Convert dissolved oxygen concentrations to mg/L before hypoxia screening.

## 5. Forecasts and verification

The persistence baseline in `science/forecast.py` repeats one observed time slice for 1 to 30 subsequent days. It records the initialization timestamp and valid times and limits uncompressed forecast output to 512 MiB. It performs no forcing or learned inference.

### Multi-model forecast verification (`science/evaluation.py`)
- Enforces common-mask paired sampling by default (`common_mask=true`) so competing models are scored over identical valid grid cells.
- Supports explicit `cell_area` weights or `cos(latitude)` area weighting for Bias, MAE, RMSE, Centered RMSE, standard deviation ratio, Pearson `r`, Anomaly Correlation Coefficient (`ACC`), and MSE Skill Score, rendered via polar Taylor Diagrams.

## 6. Reproducibility & Operating Limits
- Each persisted scientific run records an isolated `manifest.json` with parameters, software versions, and input/output SHA-256 digests.
- Direct HTTP downloaders cover NOAA OISST v2.1 (including an NCEI fallback for requests of up to seven days), NOAA ERSST v5, ERDDAP search, and Argo GDAC profiles. Copernicus Marine (CMEMS) and GEBCO require external credentials or manual portal downloads.
- Generated MATLAB scripts are template-checked statically; OceanDSH does not bundle a MATLAB runtime.
