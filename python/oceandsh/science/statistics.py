"""Area-weighted summary statistics and trend metrics."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import numpy as np
from scipy import stats

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path
from ..data.inspect import LAT_ALIASES, LON_ALIASES, TIME_ALIASES, classify_vertical_coordinate, find_coord_name


def compute_summary(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Compute area-weighted statistics, quantiles, missing counts, and optional linear trend."""
    path = resolve_input_path(params["path"], cwd=cwd)
    var_name = str(params.get("variable") or "").strip()
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        if not var_name:
            var_name = next((v for v in ds.data_vars if not v.upper().endswith("_QC")), "")
        if var_name not in ds.data_vars:
            raise ValueError(f"Variable '{var_name}' not found in {path.name}. Available: {list(ds.data_vars)}")

        da = ds[var_name]
        arr = np.asarray(da.values, dtype=float)
        total_cells = int(arr.size)
        valid_mask = np.isfinite(arr)
        missing_cells = int(total_cells - np.sum(valid_mask))
        valid = arr[valid_mask]
        if valid.size == 0:
            raise ValueError(f"Variable '{var_name}' contains no finite values.")

        # Spatial cos(lat) weighting when lat dimension is present
        lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
        weight_mode = "unweighted"
        weighted_mean = float(np.mean(valid))
        weighted_std = float(np.std(valid, ddof=1)) if valid.size > 1 else 0.0

        if lat_name and lat_name in da.dims and not params.get("unweighted"):
            lat_vals = np.asarray(ds[lat_name].values, dtype=float)
            if lat_vals.ndim == 1:
                axis_idx = da.dims.index(lat_name)
                shape = [1] * da.ndim
                shape[axis_idx] = lat_vals.size
                w_lat = np.cos(np.deg2rad(np.clip(lat_vals, -89.9, 89.9))).reshape(shape)
                w_full = np.broadcast_to(w_lat, arr.shape)
                w_valid = w_full[valid_mask]
                w_sum = float(np.sum(w_valid))
                if w_sum > 0:
                    weighted_mean = float(np.sum(valid * w_valid) / w_sum)
                    weighted_std = float(np.sqrt(np.sum(w_valid * (valid - weighted_mean) ** 2) / w_sum))
                    weight_mode = f"cos({lat_name})"
        else:
            warnings.append("Computed unweighted sample statistics (no 1D latitude dimension applied).")

        q5, q25, q50, q75, q95 = np.percentile(valid, [5, 25, 50, 75, 95])

        trend_info = None
        if arr.ndim == 1 and valid.size >= 6 and np.ptp(valid) == 0:
            warnings.append("Constant series. Trend correlation and significance are undefined.")
        elif arr.ndim == 1 and valid.size >= 6:
            idx = np.arange(arr.size, dtype=float)[valid_mask]
            slope, intercept, r_val, p_val, stderr = stats.linregress(idx, valid)
            trend_info = {
                "slope_per_step": round(float(slope), 6),
                "p_value": round(float(p_val), 6),
                "r_squared": round(float(r_val ** 2), 4),
                "stderr": round(float(stderr), 6),
            }

        lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
        time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
        vert = classify_vertical_coordinate(ds)
        vert_name = vert.get("name")

        spatial_bounds = None
        if lat_name and lon_name and lat_name in da.dims and lon_name in da.dims:
            lat_v = np.asarray(ds[lat_name].values, dtype=float)
            lon_v = np.asarray(ds[lon_name].values, dtype=float)
            if lat_v.size and lon_v.size and np.any(np.isfinite(lat_v)) and np.any(np.isfinite(lon_v)):
                spatial_bounds = {
                    "west": round(float(np.nanmin(lon_v)), 4),
                    "south": round(float(np.nanmin(lat_v)), 4),
                    "east": round(float(np.nanmax(lon_v)), 4),
                    "north": round(float(np.nanmax(lat_v)), 4),
                }

        time_range = None
        time_steps = None
        if time_name and time_name in da.dims and time_name in ds.coords:
            t_vals = ds[time_name].values
            if len(t_vals):
                time_steps = int(len(t_vals))
                time_range = [str(t_vals[0])[:19], str(t_vals[-1])[:19]]

        depth_range = None
        if vert_name and vert_name in da.dims and vert_name in ds.coords:
            z_vals = np.asarray(ds[vert_name].values, dtype=float)
            if z_vals.size and np.any(np.isfinite(z_vals)):
                depth_range = [
                    round(float(np.nanmin(z_vals)), 3),
                    round(float(np.nanmax(z_vals)), 3),
                    str(vert.get("units") or "m"),
                ]

        summary = {
            "variable": var_name,
            "units": da.attrs.get("units"),
            "dims": list(da.dims),
            "shape": [int(s) for s in da.shape],
            "weight_mode": weight_mode,
            "total_cells": total_cells,
            "valid_cells": int(valid.size),
            "missing_cells": missing_cells,
            "missing_pct": round(100.0 * missing_cells / total_cells, 2),
            "mean": round(weighted_mean, 5),
            "std": round(weighted_std, 5),
            "min": round(float(np.min(valid)), 5),
            "p05": round(float(q5), 5),
            "p25": round(float(q25), 5),
            "median": round(float(q50), 5),
            "p75": round(float(q75), 5),
            "p95": round(float(q95), 5),
            "max": round(float(np.max(valid)), 5),
            "trend": trend_info,
        }
        if spatial_bounds:
            summary["spatial_bounds"] = spatial_bounds
        if time_range:
            summary["time_range"] = time_range
            summary["time_steps"] = time_steps
        if depth_range:
            summary["depth_range"] = depth_range
    finally:
        ds.close()

    manifest = write_manifest(
        run_dir,
        "summary",
        params,
        inputs=[path],
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "summary",
        "status": "ok",
        "summary": summary,
        "warnings": warnings,
        "manifest": manifest,
    }
