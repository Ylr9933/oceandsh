"""Non-destructive spatio-temporal and vertical subsetting for rectilinear NetCDF files."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any
import numpy as np
import xarray as xr

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path, save_netcdf_dataset, validate_bbox, validate_date_range
from .inspect import LAT_ALIASES, LON_ALIASES, TIME_ALIASES, classify_grid_geometry, classify_vertical_coordinate, find_coord_name


def _slice_axis(da: xr.Dataset, axis_name: str, low: float, high: float) -> xr.Dataset:
    vals = np.asarray(da[axis_name].values, dtype=float)
    if vals.size >= 2 and vals[0] > vals[-1]:
        return da.sel({axis_name: slice(high, low)})
    return da.sel({axis_name: slice(low, high)})


def subset_dataset(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Create a lossless subsetted NetCDF file without mutating the source dataset."""
    path = resolve_input_path(params["path"], cwd=cwd)
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
        lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
        time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
        vertical = classify_vertical_coordinate(ds)
        geometry = classify_grid_geometry(ds, lat_name, lon_name)

        if geometry == "curvilinear_2d":
            raise ValueError("Cannot apply rectilinear bbox subsetting to a curvilinear 2D grid. Regrid first.")

        sub = ds
        if params.get("variables"):
            req_vars = [v.strip() for v in params["variables"] if v.strip()]
            missing = [v for v in req_vars if v not in sub.data_vars]
            if missing:
                raise ValueError(f"Requested variables not found: {missing}")
            sub = sub[req_vars]

        if params.get("bbox"):
            if not (lat_name and lon_name):
                raise ValueError("Dataset does not expose recognizable latitude/longitude coordinates for bbox subsetting.")
            west, south, east, north = validate_bbox(params["bbox"])
            lon_vals = np.asarray(sub[lon_name].values, dtype=float)
            if np.nanmax(lon_vals) > 180.0 and west < 0:
                west = west % 360.0
                east = east % 360.0
                warnings.append("Converted negative west/east bounds to [0, 360) to match dataset longitude convention.")
            elif np.nanmax(lon_vals) <= 180.0 and east > 180.0:
                west = ((west + 180.0) % 360.0) - 180.0
                east = ((east + 180.0) % 360.0) - 180.0
                warnings.append("Converted >180 longitude bounds to [-180, 180] to match dataset convention.")

            sub = _slice_axis(sub, lat_name, south, north)
            if west > east:
                # Split across antimeridian and concatenate along longitude
                lon_max_ds = float(np.nanmax(lon_vals))
                if lon_max_ds > 180.0:
                    west_360 = west % 360.0
                    east_360 = east % 360.0
                    if west_360 <= east_360:
                        sub = _slice_axis(sub, lon_name, west_360, east_360)
                    else:
                        part_w = _slice_axis(sub, lon_name, west_360, 360.0)
                        part_e = _slice_axis(sub, lon_name, 0.0, east_360)
                        sub = xr.concat([part_w, part_e], dim=lon_name)
                else:
                    part_w = _slice_axis(sub, lon_name, west, 180.0)
                    part_e = _slice_axis(sub, lon_name, -180.0, east)
                    sub = xr.concat([part_w, part_e], dim=lon_name)
                warnings.append("Applied antimeridian date-line split concatenation along longitude.")
            else:
                sub = _slice_axis(sub, lon_name, west, east)

        if params.get("start") and params.get("end"):
            if not time_name:
                raise ValueError("Dataset has no time coordinate for temporal subsetting.")
            d_start, d_end = validate_date_range(params["start"], params["end"])
            sub = sub.sel({time_name: slice(d_start.isoformat(), d_end.isoformat())})

        if params.get("depth_range") and vertical.get("name"):
            vname = vertical["name"]
            z0, z1 = float(params["depth_range"][0]), float(params["depth_range"][1])
            if vertical["kind"] == "sigma_terrain_following":
                warnings.append(f"Slicing sigma axis '{vname}' directly in sigma units, not meters.")
            sub = _slice_axis(sub, vname, min(z0, z1), max(z0, z1))

        for dim_name, dim_len in sub.sizes.items():
            if dim_len == 0:
                raise ValueError(f"Subset produced empty dimension '{dim_name}'. Expand bounds or verify coordinates.")

        var_tag = ""
        if params.get("variables"):
            var_tag = "_".join("".join(ch for ch in str(v).lower() if ch.isalnum()) for v in list(params["variables"])[:2] if v)
        short_hash = hashlib.sha1(str(sorted(params.items())).encode("utf-8")).hexdigest()[:6]
        suffix_parts = [p for p in (var_tag, short_hash) if p]
        out_path = run_dir / f"subset_{path.stem}_{'_'.join(suffix_parts)}.nc"
        sub.attrs = {
            **sub.attrs,
            "oceandsh_subset_source": str(path),
            "oceandsh_subset_params": str(params),
        }
        save_netcdf_dataset(sub, out_path)

        summary = {
            "source_file": path.name,
            "output_file": out_path.name,
            "output_path": str(out_path.resolve()),
            "dimensions": {k: int(v) for k, v in sub.sizes.items()},
            "variables": list(sub.data_vars),
        }
    finally:
        ds.close()

    manifest = write_manifest(
        run_dir,
        "subset",
        params,
        inputs=[path],
        outputs=[out_path],
        summary=summary,
        warnings=warnings,
        source_meta={"origin": "derived_subset", "source_file": path.name},
    )
    return {
        "action": "subset",
        "status": "ok",
        "summary": summary,
        "artifacts": {"dataset_nc": str(out_path.resolve())},
        "warnings": warnings,
        "manifest": manifest,
    }
