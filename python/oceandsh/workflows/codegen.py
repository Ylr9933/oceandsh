"""Dynamic Python and MATLAB code generation with AST and scientific anti-pattern auditing."""

from __future__ import annotations

import ast
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from typing import Any

from ..core.provenance import create_run_dir, write_manifest


PYTHON_TEMPLATES: dict[str, str] = {
    "inspect": '''"""CF-1.10 NetCDF metadata and coordinate inspection."""
import xarray as xr

ds = xr.open_dataset(r"{path}")
print("Dimensions:", dict(ds.sizes))
print("Calendar:", ds.coords.get("time", None).attrs.get("calendar") if "time" in ds.coords else "N/A")
for name, da in ds.data_vars.items():
    print(f"{{name}}: dims={{da.dims}}, units={{da.attrs.get('units')}}, std={{da.attrs.get('standard_name')}}")
''',
    "plot_sst": '''"""Area-weighted SST summary and publication figure using cmocean."""
import cmocean
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr

ds = xr.open_dataset(r"{path}")
da = ds["{variable}"]
if "{time}" in da.dims:
    da = da.isel({{"{time}": 0}})
for zdim in {z_tuple}:
    if zdim in da.dims:
        da = da.isel({{zdim: 0}})
        break
weights = np.cos(np.deg2rad(ds["{lat}"]))
mean_val = float(da.weighted(weights).mean())
print(f"Area-weighted mean {variable}: {{mean_val:.3f}} {{da.attrs.get('units', '')}}")

fig, ax = plt.subplots(figsize=(8, 5))
da.plot(ax=ax, cmap=cmocean.cm.thermal)
ax.set_title("{variable} Spatial Field")
plt.tight_layout()
plt.savefig("sst_field.png", dpi=260)
''',
    "plot_currents": '''"""Ocean current speed shading with subsampled quiver arrows."""
import cmocean
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr

ds = xr.open_dataset(r"{path}")
u = ds["{u_var}"].isel({{"{time}": 0}}) if "{time}" in ds["{u_var}"].dims else ds["{u_var}"]
v = ds["{v_var}"].isel({{"{time}": 0}}) if "{time}" in ds["{v_var}"].dims else ds["{v_var}"]
for zdim in {z_tuple}:
    if zdim in u.dims:
        u = u.isel({{zdim: 0}})
    if zdim in v.dims:
        v = v.isel({{zdim: 0}})
speed = np.hypot(u, v)

fig, ax = plt.subplots(figsize=(8.5, 5.2))
speed.plot(ax=ax, cmap=cmocean.cm.speed)
step = max(1, len(ds["{lon}"]) // 20)
ax.quiver(ds["{lon}"][::step], ds["{lat}"][::step], u[::step, ::step], v[::step, ::step])
ax.set_title("Surface Ocean Currents")
plt.tight_layout()
plt.savefig("currents_field.png", dpi=260)
''',
    "argo_mld_ts": '''"""TEOS-10 Argo profile analysis: SA, CT, sigma-0, and Mixed Layer Depth."""
import gsw
import numpy as np
import xarray as xr

ds = xr.open_dataset(r"{path}")
p = ds["PRES_ADJUSTED"].isel(N_PROF=0).to_numpy()
t = ds["TEMP_ADJUSTED"].isel(N_PROF=0).to_numpy()
sp = ds["PSAL_ADJUSTED"].isel(N_PROF=0).to_numpy()
qc_t = ds["TEMP_ADJUSTED_QC"].isel(N_PROF=0).astype(str).to_numpy()
qc_s = ds["PSAL_ADJUSTED_QC"].isel(N_PROF=0).astype(str).to_numpy()

mask = np.isfinite(p) & np.isfinite(t) & np.isfinite(sp) & np.isin(qc_t, ["1", "2"]) & np.isin(qc_s, ["1", "2"])
p, t, sp = p[mask], t[mask], sp[mask]
lat = float(ds["LATITUDE"].isel(N_PROF=0)) if "LATITUDE" in ds else 15.0
lon = float(ds["LONGITUDE"].isel(N_PROF=0)) if "LONGITUDE" in ds else 115.0

sa = gsw.SA_from_SP(sp, p, lon, lat)
ct = gsw.CT_from_t(sa, t, p)
sigma0 = gsw.sigma0(sa, ct)
ref_idx = int(np.argmin(np.abs(p - 10.0)))
mld_idx = next((i for i in range(ref_idx + 1, len(p)) if sigma0[i] >= sigma0[ref_idx] + 0.03), len(p) - 1)
print(f"Valid levels: {{len(p)}}, MLD: {{p[mld_idx]:.2f}} dbar")
''',
    "mhw_hobday": '''"""Hobday (2016) Marine Heatwave climatology and 90th-percentile threshold."""
import numpy as np
import pandas as pd
import xarray as xr

ds = xr.open_dataset(r"{path}")
da = ds["{variable}"]
if da.ndim > 1:
    if "{lat}" in da.dims:
        weights = np.cos(np.deg2rad(ds["{lat}"]))
        da = da.weighted(weights).mean(dim=[d for d in da.dims if d != "{time}"])
    else:
        da = da.mean(dim=[d for d in da.dims if d != "{time}"])
dates = pd.to_datetime(ds["{time}"].values)
vals = da.to_numpy()
doy = dates.dayofyear.to_numpy()

clim = np.array([np.nanmean(vals[np.minimum(np.abs(doy - d), 365 - np.abs(doy - d)) <= 5]) for d in range(1, 366)])
p90 = np.array([np.nanpercentile(vals[np.minimum(np.abs(doy - d), 365 - np.abs(doy - d)) <= 5], 90) for d in range(1, 366)])
exceed = vals > p90[np.clip(doy - 1, 0, 364)]
print(f"Days above P90 threshold: {{int(np.sum(exceed))}} / {{len(vals)}}")
''',
    "monthly_sst": '''"""Batch-load all local NetCDF files in the workspace and plot monthly mean SST."""
from pathlib import Path
import cmocean
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr
from oceandsh.core.validation import open_netcdf_dataset
from oceandsh.plotting.coastlines import draw_land_mask

nc_files = sorted(
    p for p in Path(".").rglob("*.nc")
    if ".venv" not in p.parts and "node_modules" not in p.parts and not p.name.startswith("qc_")
)
if not nc_files:
    raise FileNotFoundError("No NetCDF (.nc) files found in the current directory.")

datasets = []
for p in nc_files:
    ds = open_netcdf_dataset(p)
    if "{variable}" in ds.data_vars and "{time}" in ds["{variable}"].dims:
        da = ds["{variable}"]
        for zdim in {z_tuple}:
            if zdim in da.dims:
                da = da.isel({{zdim: 0}})
        datasets.append(da.load())
    ds.close()

if not datasets:
    raise ValueError("No NetCDF files contained variable '{variable}' with a '{time}' dimension.")

combined = xr.concat(datasets, dim="{time}").sortby("{time}")
monthly = combined.groupby("{time}.month").mean(dim="{time}", skipna=True)
months = [int(m) for m in monthly["month"].values]
print(f"Combined {{len(datasets)}} file(s), {{combined.sizes['{time}']}} time steps across months: {{months}}")

ncols = min(4, len(months))
nrows = int(np.ceil(len(months) / ncols))
fig, axes = plt.subplots(nrows, ncols, figsize=(4.2 * ncols, 3.4 * nrows), squeeze=False)
vmin = float(np.nanpercentile(monthly.values, 2))
vmax = float(np.nanpercentile(monthly.values, 98))
mesh = None
for idx, m in enumerate(months):
    ax = axes[idx // ncols][idx % ncols]
    sl = monthly.sel(month=m)
    lons = sl["{lon}"].values
    lats = sl["{lat}"].values
    mesh = ax.pcolormesh(lons, lats, sl.values, shading="auto", cmap=cmocean.cm.thermal, vmin=vmin, vmax=vmax)
    draw_land_mask(ax, float(np.min(lons)), float(np.max(lons)), float(np.min(lats)), float(np.max(lats)))
    ax.set_title(f"Month {{m:02d}}")
for idx in range(len(months), nrows * ncols):
    axes[idx // ncols][idx % ncols].set_visible(False)
if mesh is not None:
    fig.colorbar(mesh, ax=axes.ravel().tolist(), shrink=0.88, label="{variable} [°C]")
fig.suptitle("Monthly Mean Sea Surface Temperature", fontweight="bold")
plt.savefig("monthly_mean_sst.png", dpi=240, bbox_inches="tight")
plt.savefig("monthly_mean_sst.pdf", bbox_inches="tight")
''',
    "forecast_eval": '''"""Area-weighted multi-model ocean forecast evaluation with common mask."""
import numpy as np
import xarray as xr

ds = xr.open_dataset(r"{path}")
obs = ds["{obs_var}"].to_numpy()
mod = ds["{model_var}"].to_numpy()
w = ds["{weight_var}"].to_numpy() if "{weight_var}" in ds else np.cos(np.deg2rad(ds["{lat}"].to_numpy()))[:, None]
w = np.broadcast_to(w, obs.shape)
mask = np.isfinite(obs) & np.isfinite(mod) & np.isfinite(w)
wn = w[mask] / np.sum(w[mask])
diff = mod[mask] - obs[mask]
bias = float(np.sum(wn * diff))
rmse = float(np.sqrt(np.sum(wn * diff ** 2)))
print(f"Paired samples: {{int(np.sum(mask))}}, Bias={{bias:.4f}}, RMSE={{rmse:.4f}}")
''',
}

MATLAB_TEMPLATES: dict[str, str] = {
    "inspect": """% CF-1.10 NetCDF metadata inspection in MATLAB
ncfile = '{path}';
info = ncinfo(ncfile);
disp(struct2table(info.Variables));
""",
    "plot_sst": """% Area-weighted SST plot in MATLAB
ncfile = '{path}';
lon = double(ncread(ncfile, '{lon}'));
lat = double(ncread(ncfile, '{lat}'));
fld = double(ncread(ncfile, '{variable}'));
if ndims(fld) == 4, fld = fld(:,:,1,1); elseif ndims(fld) == 3, fld = fld(:,:,1); end
[LON, LAT] = meshgrid(lon, lat);
w = cosd(LAT);
fld_t = fld';
valid = ~isnan(fld_t);
w_mean = sum(fld_t(valid) .* w(valid)) / sum(w(valid));
fprintf('Area-weighted mean {variable}: %.3f\\n', w_mean);
figure; pcolor(LON, LAT, fld'); shading flat; colorbar;
title('{variable} Spatial Field'); xlabel('Longitude'); ylabel('Latitude');
""",
    "plot_currents": """% Surface ocean current quiver plot in MATLAB
ncfile = '{path}';
lon = double(ncread(ncfile, '{lon}'));
lat = double(ncread(ncfile, '{lat}'));
u = double(ncread(ncfile, '{u_var}'));
v = double(ncread(ncfile, '{v_var}'));
if ndims(u) == 4, u = u(:,:,1,1); v = v(:,:,1,1); elseif ndims(u) == 3, u = u(:,:,1); v = v(:,:,1); end
spd = hypot(u', v');
[LON, LAT] = meshgrid(lon, lat);
figure; pcolor(LON, LAT, spd); shading flat; colorbar; hold on;
step = max(1, floor(numel(lon) / 20));
quiver(LON(1:step:end,1:step:end), LAT(1:step:end,1:step:end), u'(1:step:end,1:step:end), v'(1:step:end,1:step:end), 'k');
title('Surface Ocean Currents');
""",
    "argo_mld_ts": """% TEOS-10 Argo profile analysis using GSW MATLAB toolbox
ncfile = '{path}';
p = double(ncread(ncfile, 'PRES_ADJUSTED'));
t = double(ncread(ncfile, 'TEMP_ADJUSTED'));
sp = double(ncread(ncfile, 'PSAL_ADJUSTED'));
lat_v = double(ncread(ncfile, 'LATITUDE'));
lon_v = double(ncread(ncfile, 'LONGITUDE'));
p = p(:,1); t = t(:,1); sp = sp(:,1);
valid = isfinite(p) & isfinite(t) & isfinite(sp);
p = p(valid); t = t(valid); sp = sp(valid);
sa = gsw_SA_from_SP(sp, p, lon_v(1), lat_v(1));
ct = gsw_CT_from_t(sa, t, p);
sigma0 = gsw_sigma0(sa, ct);
[~, ref_idx] = min(abs(p - 10.0));
idx = find(sigma0(ref_idx+1:end) >= sigma0(ref_idx) + 0.03, 1) + ref_idx;
fprintf('MLD = %.2f dbar at (%.2f, %.2f)\\n', p(idx), lat_v(1), lon_v(1));
""",
    "mhw_hobday": """% Seasonal Hobday P90 Marine Heatwave exceedance diagnostic in MATLAB
ncfile = '{path}';
sst = double(ncread(ncfile, '{variable}'));
t_raw = double(ncread(ncfile, 'time'));
% Adjust baseline reference date if NetCDF time units differ
dt = datetime(1993, 1, 1) + days(t_raw - t_raw(1));
doy = day(dt, 'dayofyear');
p90_doy = nan(365, 1);
for d = 1:365
    win = abs(mod(doy - d + 182, 365) - 182) <= 5;
    p90_doy(d) = prctile(sst(win), 90);
end
thresh = p90_doy(min(doy, 365));
exceed = sst(:) > thresh(:);
fprintf('Exceedance days above seasonal P90 = %d / %d\\n', sum(exceed), numel(sst));
""",
    "monthly_sst": """% Batch-load NetCDF files and compute monthly mean SST in MATLAB
files = dir('**/*.nc');
fprintf('Found %d NetCDF files.\\n', numel(files));
""",
    "forecast_eval": """% Area-weighted forecast Bias and RMSE in MATLAB
ncfile = '{path}';
obs = double(ncread(ncfile, '{obs_var}'));
mod = double(ncread(ncfile, '{model_var}'));
lat = double(ncread(ncfile, '{lat}'));
[~, LAT] = meshgrid(1:size(obs,1), lat);
w = cosd(LAT');
valid = isfinite(obs) & isfinite(mod);
wn = w(valid) / sum(w(valid));
diff = mod(valid) - obs(valid);
fprintf('Paired=%d, Bias=%.4f, RMSE=%.4f\\n', sum(valid(:)), sum(wn.*diff), sqrt(sum(wn.*(diff.^2))));
""",
}


def audit_python_code(code: str) -> dict[str, Any]:
    """Run AST syntax validation and oceanographic static best-practice checks."""
    ast_ok = True
    syntax_error = None
    try:
        ast.parse(code)
    except SyntaxError as exc:
        ast_ok = False
        syntax_error = f"Line {exc.lineno}: {exc.msg}"

    anti_patterns: list[str] = []
    if ".mean(" in code and "weighted" not in code and "cos" not in code and ("lat" in code or "sst" in code):
        anti_patterns.append("Spatial mean without cosine(latitude) or cell_area weighting detected.")
    if "TEMP" in code and "TEMP_ADJUSTED" not in code:
        anti_patterns.append("Reads raw Argo TEMP without checking TEMP_ADJUSTED and *_QC flags.")
    if "sigma" in code.lower() and "depth" in code.lower():
        anti_patterns.append("Check vertical coordinate convention: do not assume sigma levels equal meters.")

    return {
        "syntax_valid": ast_ok,
        "syntax_error": syntax_error,
        "anti_patterns": anti_patterns,
    }


def render_code_pair(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Render Python and MATLAB templates + audit metadata without creating a run artifact directory."""
    task = str(params.get("task") or "plot_sst").strip().lower()
    if task not in PYTHON_TEMPLATES:
        raise ValueError(f"Unsupported code task '{task}'. Choose from {list(PYTHON_TEMPLATES)}.")

    raw_path = str(params.get("path") or "ocean_dataset.nc").strip()
    display_path = raw_path
    if cwd and raw_path != "ocean_dataset.nc":
        try:
            rel = Path(raw_path).resolve().relative_to(Path(cwd).resolve())
            display_path = rel.as_posix()
        except Exception:  # noqa: BLE001
            display_path = Path(raw_path).name

    detected: dict[str, str] = {}
    if raw_path != "ocean_dataset.nc":
        try:
            from ..core.validation import open_netcdf_dataset, resolve_input_path
            from ..data.inspect import LAT_ALIASES, LON_ALIASES, TIME_ALIASES, classify_vertical_coordinate, find_coord_name

            resolved_nc = resolve_input_path(raw_path, cwd=cwd)
            if resolved_nc.is_file() and resolved_nc.suffix.lower() in {".nc", ".nc4", ".cdf"}:
                ds_hdr = open_netcdf_dataset(resolved_nc)
                try:
                    data_names = [str(v) for v in ds_hdr.data_vars if not str(v).upper().endswith("_QC")]
                    detected["lat"] = find_coord_name(ds_hdr, LAT_ALIASES, {"latitude"}) or "lat"
                    detected["lon"] = find_coord_name(ds_hdr, LON_ALIASES, {"longitude"}) or "lon"
                    detected["time"] = find_coord_name(ds_hdr, TIME_ALIASES, {"time"}) or "time"
                    detected["depth"] = classify_vertical_coordinate(ds_hdr).get("name") or "depth"
                    if data_names:
                        detected["variable"] = data_names[0]
                    for v in data_names:
                        low = v.lower()
                        if low in {"u", "uo", "u_surf", "eastward_sea_water_velocity"}:
                            detected["u_var"] = v
                        elif low in {"v", "vo", "v_surf", "northward_sea_water_velocity"}:
                            detected["v_var"] = v
                        elif low.startswith("obs"):
                            detected["obs_var"] = v
                        elif low.startswith(("model", "fcst", "xihe", "hycom")) and "model_var" not in detected:
                            detected["model_var"] = v
                        elif "area" in low:
                            detected["weight_var"] = v
                finally:
                    ds_hdr.close()
        except Exception:  # noqa: BLE001
            detected = {}

    z_candidates = tuple(dict.fromkeys([str(params.get("depth_name") or detected.get("depth") or "depth"), "depth", "zlev", "deptht", "lev"]))
    ctx_vars = {
        "path": display_path,
        "variable": str(params.get("variable") or detected.get("variable") or "sst"),
        "lat": str(params.get("lat_name") or detected.get("lat") or "lat"),
        "lon": str(params.get("lon_name") or detected.get("lon") or "lon"),
        "time": str(params.get("time_name") or detected.get("time") or "time"),
        "depth": z_candidates[0],
        "z_tuple": repr(z_candidates),
        "u_var": str(params.get("u_var") or detected.get("u_var") or "u"),
        "v_var": str(params.get("v_var") or detected.get("v_var") or "v"),
        "obs_var": str(params.get("obs_var") or detected.get("obs_var") or "obs_sst"),
        "model_var": str(params.get("model_var") or detected.get("model_var") or "model_xihe"),
        "weight_var": str(params.get("weight_var") or detected.get("weight_var") or "cell_area"),
    }

    py_code = PYTHON_TEMPLATES[task].format(**ctx_vars)
    mat_code = MATLAB_TEMPLATES[task].format(**ctx_vars)
    audit = audit_python_code(py_code)
    return {
        "task": task,
        "python": py_code,
        "matlab": mat_code,
        "audit": audit,
    }


def generate_code(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Generate and audit Python and MATLAB ocean analysis code templates."""
    rendered = render_code_pair(params, cwd=cwd)
    task = rendered["task"]
    py_code = rendered["python"]
    mat_code = rendered["matlab"]
    audit = rendered["audit"]

    run_dir = create_run_dir(cwd=cwd)
    py_file = run_dir / f"{task}.py"
    mat_file = run_dir / f"{task}.m"
    py_file.write_text(py_code, encoding="utf-8")
    mat_file.write_text(mat_code, encoding="utf-8")

    summary = {
        "task": task,
        "python_syntax_valid": audit["syntax_valid"],
        "anti_pattern_count": len(audit["anti_patterns"]),
        "python_path": str(py_file.resolve()),
        "matlab_path": str(mat_file.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "code",
        params,
        outputs=[py_file, mat_file],
        summary=summary,
        warnings=audit["anti_patterns"],
    )
    return {
        "action": "code",
        "status": "ok",
        "summary": summary,
        "code": {
            "python": py_code,
            "matlab": mat_code,
            "audit": audit,
        },
        "artifacts": {
            "python_script": str(py_file.resolve()),
            "matlab_script": str(mat_file.resolve()),
        },
        "warnings": audit["anti_patterns"],
        "manifest": manifest,
    }


def _diagnose_execution_failure(stderr: str, timed_out: bool) -> dict[str, Any]:
    if timed_out:
        return {
            "error_type": "TimeoutExpired",
            "error_line": None,
            "root_cause": "Script execution exceeded the allowed timeout window.",
            "fix_hints": [
                "Subset the spatio-temporal domain with xarray .isel()/.sel() before heavy computations.",
                "Verify no interactive plt.show() call is blocking execution; use plt.savefig().",
            ],
        }
    lines = [ln.strip() for ln in stderr.splitlines() if ln.strip()]
    last_line = lines[-1] if lines else "Execution failed with non-zero exit code."
    err_type = last_line.split(":", 1)[0].strip() if ":" in last_line else "RuntimeError"
    line_matches = re.findall(r'File "[^"]*script\.py", line (\d+)', stderr)
    err_line = int(line_matches[-1]) if line_matches else None

    hints: list[str] = []
    if "KeyError" in err_type:
        hints.append("Verify the variable or coordinate name against ds.data_vars and ds.coords (e.g., PRES_ADJUSTED vs PRES, lat vs latitude).")
    elif "FileNotFoundError" in err_type:
        has_non_ascii = any(ord(ch) > 127 for ch in stderr)
        mentions_nc = bool(re.search(r"\.(nc|nc4|cdf)\b|netcdf4|open_dataset", stderr, re.IGNORECASE))
        if mentions_nc or has_non_ascii:
            hints.append(
                "On Windows, the netCDF4 C library can raise FileNotFoundError for non-ASCII paths even when the file exists. "
                "Open the file directly with oceandsh.core.validation.open_netcdf_dataset(path) or xr.open_dataset(path, engine='h5netcdf') "
                "instead of copying it into the workspace."
            )
        else:
            hints.append("Confirm the dataset path is relative to the active workspace directory or use an existing workspace file.")
    elif "SyntaxError" in err_type or "IndentationError" in err_type:
        hints.append("Check parentheses, quotes, and indentation near the flagged line.")
    elif "ModuleNotFoundError" in err_type:
        if "cartopy" in stderr.lower():
            hints.append(
                "Cartopy is not bundled in OceanDSH. Use matplotlib with cmocean and "
                "oceandsh.plotting.coastlines.draw_land_mask(ax, lon_min, lon_max, lat_min, lat_max) for offline Natural Earth 50m coastlines."
            )
        else:
            hints.append("Only packages in the OceanDSH scientific environment (numpy, scipy, xarray, netCDF4, h5netcdf, gsw, cmocean, pandas, matplotlib) are guaranteed.")
    elif "ValueError" in err_type or "IndexError" in err_type:
        hints.append("Check array dimensions or empty NaN/QC masks after filtering (ensure valid levels or finite grid points remain).")
    else:
        hints.append("Review the traceback above or click Ask AI to Auto-Debug with full stderr and dataset schema context.")

    return {
        "error_type": err_type,
        "error_line": err_line,
        "root_cause": last_line,
        "fix_hints": hints,
    }


def run_and_debug_code(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Execute user/generated ocean analysis Python code in the local runtime and diagnose failures."""
    code_text = str(params.get("code") or "").strip()
    if not code_text:
        raise ValueError("Provide Python source code in 'code' to execute and debug.")
    timeout_s = max(5, min(120, int(params.get("timeout_s") or 45)))

    work_root = Path(cwd).resolve() if cwd else Path.cwd()
    run_dir = create_run_dir(cwd=work_root)
    script_path = run_dir / "script.py"
    script_path.write_text(code_text + "\n", encoding="utf-8")

    audit = audit_python_code(code_text)
    env = os.environ.copy()
    env["MPLBACKEND"] = "Agg"
    env.setdefault("PYTHONUTF8", "1")
    env.setdefault("PYTHONIOENCODING", "utf-8")

    t0 = time.perf_counter()
    started_epoch = time.time() - 0.5
    timed_out = False
    stdout = ""
    stderr = ""
    returncode = 1
    try:
        proc = subprocess.run(
            [sys.executable, str(script_path)],
            cwd=str(work_root),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_s,
            check=False,
        )
        stdout = proc.stdout or ""
        stderr = proc.stderr or ""
        returncode = proc.returncode
    except subprocess.TimeoutExpired as exc:
        timed_out = True
        stdout = (exc.stdout.decode("utf-8", errors="replace") if isinstance(exc.stdout, bytes) else (exc.stdout or ""))
        stderr = (exc.stderr.decode("utf-8", errors="replace") if isinstance(exc.stderr, bytes) else (exc.stderr or "")) + f"\nTimeoutExpired: exceeded {timeout_s}s"
        returncode = -1

    duration_ms = int((time.perf_counter() - t0) * 1000)
    passed = (returncode == 0) and not timed_out
    diagnostics = None if passed else _diagnose_execution_failure(stderr, timed_out)

    # Detect PNG & PDF figures produced during this execution (in run_dir, work_root, or common figure folders)
    outputs: list[Path] = [script_path]
    artifacts: dict[str, str] = {"script_py": str(script_path.resolve())}
    search_dirs = [run_dir, work_root, work_root / "figures", work_root / "output", work_root / "plots"]
    generated_pngs: list[Path] = []
    generated_pdfs: list[Path] = []
    seen_figs: set[Path] = set()
    for search_dir in search_dirs:
        if not search_dir.is_dir():
            continue
        for cand in sorted(search_dir.glob("*.png"), key=lambda p: p.stat().st_mtime, reverse=True):
            resolved = cand.resolve()
            if resolved not in seen_figs and cand.stat().st_mtime >= started_epoch:
                seen_figs.add(resolved)
                generated_pngs.append(cand)
        for cand in sorted(search_dir.glob("*.pdf"), key=lambda p: p.stat().st_mtime, reverse=True):
            resolved = cand.resolve()
            if resolved not in seen_figs and cand.stat().st_mtime >= started_epoch:
                seen_figs.add(resolved)
                generated_pdfs.append(cand)

    generated_fig: Path | None = generated_pngs[0] if generated_pngs else None
    if generated_fig is not None:
        dest_png = run_dir / "output_figure.png"
        if generated_fig.resolve() != dest_png.resolve():
            shutil.copy2(generated_fig, dest_png)
        outputs.append(dest_png)
        artifacts["figure_png"] = str(dest_png.resolve())
    if generated_pdfs:
        dest_pdf = run_dir / "output_figure.pdf"
        if generated_pdfs[0].resolve() != dest_pdf.resolve():
            shutil.copy2(generated_pdfs[0], dest_pdf)
        outputs.append(dest_pdf)
        artifacts["figure_pdf"] = str(dest_pdf.resolve())

    summary = {
        "task": str(params.get("task") or "custom"),
        "passed": passed,
        "returncode": returncode,
        "duration_ms": duration_ms,
        "error_type": diagnostics["error_type"] if diagnostics else None,
        "stdout_lines": len(stdout.splitlines()),
        "generated_figure": generated_fig is not None,
        "generated_figures": [str(p.resolve()) for p in generated_pngs[:8]],
    }
    warnings = list(audit["anti_patterns"])
    if diagnostics:
        warnings.append(f"{diagnostics['error_type']}: {diagnostics['root_cause']}")

    manifest = write_manifest(
        run_dir,
        "run_code",
        {"task": summary["task"], "timeout_s": timeout_s},
        outputs=outputs,
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "run_code",
        "status": "ok" if passed else "error",
        "summary": summary,
        "execution": {
            "stdout": stdout[:6000],
            "stderr": stderr[:6000],
            "diagnostics": diagnostics,
            "audit": audit,
        },
        "artifacts": artifacts,
        "warnings": warnings,
        "manifest": manifest,
    }
