"""CF-1.10 NetCDF/CDF/CSV diagnostic inspection."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import numpy as np
import pandas as pd
import xarray as xr

from ..core.catalog import CF_SEMANTIC_MAP
from ..core.provenance import create_run_dir, sha256_file, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path


LAT_ALIASES = {"lat", "latitude", "nav_lat", "y", "yc", "latitude_u", "latitude_v"}
LON_ALIASES = {"lon", "longitude", "nav_lon", "x", "xc", "longitude_u", "longitude_v"}
TIME_ALIASES = {"time", "t", "time_counter", "juld", "date"}
VERTICAL_PRESSURE_ALIASES = {"pres", "pres_adjusted", "pressure", "p"}
VERTICAL_DEPTH_ALIASES = {"depth", "deptht", "z", "zlev", "lev", "level"}
VERTICAL_SIGMA_ALIASES = {"s_rho", "s_w", "sigma", "sc_r", "sc_w", "eta"}


def find_coord_name(ds: xr.Dataset, candidates: set[str], standard_names: set[str] | None = None) -> str | None:
    """Locate a coordinate or variable matching name aliases or CF standard_name."""
    all_names = list(ds.coords) + list(ds.data_vars)
    for name in all_names:
        if name.lower() in candidates:
            return name
    if standard_names:
        for name in all_names:
            std = str(ds[name].attrs.get("standard_name", "")).lower()
            if std in standard_names:
                return name
    return None


def classify_vertical_coordinate(ds: xr.Dataset) -> dict[str, Any]:
    """Classify vertical axis type without guessing depth conversions."""
    coord_names = set(ds.coords)
    all_names = list(ds.coords) + list(ds.data_vars)
    for name in all_names:
        low = name.lower()
        da = ds[name]
        attrs = da.attrs
        std = str(attrs.get("standard_name", "")).lower()
        units = str(attrs.get("units", "")).lower()
        positive = str(attrs.get("positive", "")).lower()

        # Skip horizontal surface height variables (e.g., ssh/zos/adt in meters)
        if name not in coord_names and da.ndim >= 2 and "sea_surface_height" in std:
            continue
        if name not in coord_names and low in {"ssh", "zos", "adt", "sla"}:
            continue

        if low in VERTICAL_SIGMA_ALIASES or "sigma" in std or "s_coordinate" in std:
            return {
                "kind": "sigma_terrain_following",
                "name": name,
                "units": units or None,
                "positive": positive or None,
                "warning": (
                    f"Vertical coordinate '{name}' appears terrain-following (sigma). "
                    "Do NOT treat values as meters without bathymetry and stretching transformation."
                ),
            }
        if low in VERTICAL_PRESSURE_ALIASES or "pressure" in std or "dbar" in units:
            return {
                "kind": "pressure_dbar",
                "name": name,
                "units": units or None,
                "positive": positive or "down",
                "warning": None,
            }
        if (
            low in VERTICAL_DEPTH_ALIASES
            or std == "depth"
            or (name in coord_names and units in {"m", "meter", "meters"} and low not in LAT_ALIASES | LON_ALIASES)
        ):
            return {
                "kind": "z_depth",
                "name": name,
                "units": units or None,
                "positive": positive or None,
                "warning": None if units else f"Depth coordinate '{name}' is missing units metadata.",
            }

    return {"kind": "surface_or_unknown", "name": None, "units": None, "positive": None, "warning": None}


def classify_grid_geometry(ds: xr.Dataset, lat_name: str | None, lon_name: str | None) -> str:
    """Identify grid topology (rectilinear, curvilinear, profile, or timeseries)."""
    if any(k in ds.dims for k in ("N_PROF", "n_prof")) or "PRES_ADJUSTED" in ds or "PRES" in ds:
        return "profile_collection"
    if lat_name and lon_name:
        if ds[lat_name].ndim == 1 and ds[lon_name].ndim == 1:
            return "rectilinear_1d"
        if ds[lat_name].ndim >= 2 or ds[lon_name].ndim >= 2:
            return "curvilinear_2d"
    if len(ds.dims) == 1:
        return "timeseries_1d"
    return "unstructured_or_other"


def _summarize_numeric_array(arr: np.ndarray) -> dict[str, Any]:
    total = int(arr.size)
    if total == 0:
        return {"count": 0, "missing_count": 0, "missing_pct": 0.0, "min": None, "max": None, "mean": None}
    finite_mask = np.isfinite(arr)
    valid = arr[finite_mask]
    missing_count = int(total - valid.size)
    if valid.size == 0:
        return {"count": total, "missing_count": missing_count, "missing_pct": 100.0, "min": None, "max": None, "mean": None}
    return {
        "count": total,
        "missing_count": missing_count,
        "missing_pct": round(100.0 * missing_count / total, 2),
        "min": round(float(np.min(valid)), 6),
        "max": round(float(np.max(valid)), 6),
        "mean": round(float(np.mean(valid)), 6),
    }


def _infer_semantic(var_name: str, attrs: dict[str, Any]) -> dict[str, str | None]:
    std = str(attrs.get("standard_name", "")).strip()
    if std in CF_SEMANTIC_MAP:
        entry = CF_SEMANTIC_MAP[std]
        return {"meaning": entry["meaning"], "canonical_unit": entry["canonical_unit"], "suggested_cmap": entry["cmap"]}
    low = var_name.lower()
    if "sst" in low or low in {"thetao", "temp", "temp_adjusted", "analysed_sst"}:
        return {"meaning": "Ocean Temperature", "canonical_unit": "degree_C", "suggested_cmap": "thermal"}
    if "sss" in low or low in {"so", "psal", "psal_adjusted", "salinity"}:
        return {"meaning": "Sea Water Salinity", "canonical_unit": "PSU", "suggested_cmap": "haline"}
    if low in {"ssh", "zos", "adt", "sla"}:
        return {"meaning": "Sea Surface Height / Anomaly", "canonical_unit": "m", "suggested_cmap": "balance"}
    if low in {"u", "uo", "u_curr", "ugos"}:
        return {"meaning": "Eastward Current Velocity", "canonical_unit": "m s-1", "suggested_cmap": "balance"}
    if low in {"v", "vo", "v_curr", "vgos"}:
        return {"meaning": "Northward Current Velocity", "canonical_unit": "m s-1", "suggested_cmap": "balance"}
    if low in {"o2", "doxy", "doxy_adjusted", "oxygen"}:
        return {"meaning": "Dissolved Oxygen", "canonical_unit": "mg L-1 or umol kg-1", "suggested_cmap": "oxy"}
    if "chl" in low:
        return {"meaning": "Chlorophyll-a", "canonical_unit": "mg m-3", "suggested_cmap": "algae"}
    return {"meaning": str(attrs.get("long_name") or var_name), "canonical_unit": None, "suggested_cmap": "thermal"}


def _inspect_csv(path: Path) -> dict[str, Any]:
    df = pd.read_csv(path)
    variables = []
    for col in df.columns:
        is_num = pd.api.types.is_numeric_dtype(df[col])
        stats = _summarize_numeric_array(df[col].to_numpy(dtype=float)) if is_num else {
            "count": len(df),
            "missing_count": int(df[col].isna().sum()),
            "missing_pct": round(100.0 * float(df[col].isna().mean()), 2) if len(df) else 0.0,
            "min": None,
            "max": None,
            "mean": None,
        }
        variables.append({
            "name": col,
            "dims": ["row"],
            "shape": [len(df)],
            "dtype": str(df[col].dtype),
            "units": None,
            "standard_name": None,
            "long_name": col,
            "meaning": col,
            "suggested_cmap": "thermal",
            "has_qc_variable": False,
            **stats,
        })
    return {
        "format": "csv",
        "dimensions": {"row": len(df)},
        "coordinates": {},
        "grid_geometry": "tabular_timeseries",
        "vertical_coordinate": {"kind": "none", "name": None, "units": None, "positive": None, "warning": None},
        "time_coverage": None,
        "calendar": None,
        "spatial_bounds": None,
        "global_attributes": {},
        "variables": variables,
        "warnings": ["CSV table has no embedded CF units or coordinate attributes; verify column units manually."],
    }


_SKIP_SCAN_DIRS = {".venv", "venv", "node_modules", ".git", "__pycache__", "dist", "build"}
_NC_EXTS = {".nc", ".nc4", ".cdf", ".h5", ".hdf5"}


def _inspect_directory(dir_path: Path, cwd: str | Path | None = None) -> dict[str, Any]:
    """Discover and summarize all NetCDF/HDF5 datasets in a directory for batch workflows."""
    discovered: list[Path] = []
    for p in sorted(dir_path.rglob("*")):
        if len(discovered) >= 60:
            break
        if not p.is_file() or p.suffix.lower() not in _NC_EXTS:
            continue
        if any(part in _SKIP_SCAN_DIRS or part.startswith(".partial-") for part in p.parts):
            continue
        discovered.append(p.resolve())

    hdr_res = scan_dataset_headers({"paths": [str(p) for p in discovered]}, cwd=cwd) if discovered else {"headers": {}}
    hdrs = hdr_res.get("headers") or {}
    files_meta: list[dict[str, Any]] = []
    for p in discovered:
        h = hdrs.get(str(p)) or {}
        try:
            rel = p.relative_to(dir_path).as_posix()
        except ValueError:
            rel = p.name
        files_meta.append({
            "name": p.name,
            "path": str(p),
            "relative_path": rel,
            "bytes": p.stat().st_size,
            "kind": h.get("kind") or "dataset",
            "role": h.get("role") or "other",
            "dimensions": h.get("dimensions") or {},
            "variables": [v.get("name") for v in (h.get("variables") or []) if isinstance(v, dict) and v.get("name")],
            "has_time": bool(h.get("has_time")),
            "has_latlon": bool(h.get("has_latlon")),
            "has_depth": bool(h.get("has_depth")),
            "is_derived": bool(h.get("is_derived")),
        })

    run_dir = create_run_dir(cwd=cwd)
    summary = {
        "mode": "directory",
        "directory": str(dir_path),
        "count": len(files_meta),
        "files": files_meta,
    }
    manifest = write_manifest(run_dir, "inspect", {"path": str(dir_path)}, summary=summary)
    return {
        "action": "inspect",
        "status": "ok",
        "summary": summary,
        "metadata": {"format": "directory", "directory": str(dir_path), "files": files_meta},
        "warnings": [] if files_meta else [f"No NetCDF files found in {dir_path}."],
        "manifest": manifest,
    }


def inspect_dataset(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Inspect a NetCDF/CDF/CSV file OR inventory all NetCDF files in a directory."""
    raw_input = str(params.get("path") or ".").strip() or "."
    candidate = Path(raw_input)
    if not candidate.is_absolute() and cwd:
        candidate = Path(cwd) / candidate
    if candidate.exists() and candidate.is_dir():
        return _inspect_directory(candidate.resolve(), cwd=cwd)

    path = resolve_input_path(raw_input, cwd=cwd)
    preview = bool(params.get("preview"))
    warnings: list[str] = []

    if path.suffix.lower() == ".csv":
        info = _inspect_csv(path)
        warnings.extend(info["warnings"])
    else:
        ds = open_netcdf_dataset(path)
        try:
            lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
            lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
            time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
            vertical = classify_vertical_coordinate(ds)
            if vertical.get("warning"):
                warnings.append(vertical["warning"])

            geometry = classify_grid_geometry(ds, lat_name, lon_name)
            if geometry == "curvilinear_2d":
                warnings.append("Curvilinear 2D grid detected: rectilinear index slicing is unsafe without regridding.")

            spatial_bounds = None
            if lat_name and lon_name:
                lat_vals = np.asarray(ds[lat_name].values, dtype=float)
                lon_vals = np.asarray(ds[lon_name].values, dtype=float)
                lat_f = lat_vals[np.isfinite(lat_vals)]
                lon_f = lon_vals[np.isfinite(lon_vals)]
                if lat_f.size and lon_f.size:
                    spatial_bounds = {
                        "west": round(float(np.min(lon_f)), 4),
                        "south": round(float(np.min(lat_f)), 4),
                        "east": round(float(np.max(lon_f)), 4),
                        "north": round(float(np.max(lat_f)), 4),
                        "lat_name": lat_name,
                        "lon_name": lon_name,
                    }

            time_cov = None
            calendar = None
            if time_name and ds[time_name].size > 0:
                t_da = ds[time_name]
                raw_cal = t_da.encoding.get("calendar") or t_da.attrs.get("calendar") or getattr(t_da.values.flat[0], "calendar", None)
                calendar = str(raw_cal) if raw_cal else None
                try:
                    t_vals = [str(v)[:19] for v in t_da.values.flat]
                    time_cov = {"start": t_vals[0], "end": t_vals[-1], "steps": len(t_vals), "time_name": time_name}
                except Exception:  # noqa: BLE001
                    time_cov = {"start": None, "end": None, "steps": int(t_da.size), "time_name": time_name}
                if calendar and str(calendar).lower() in {"360_day", "365_day", "noleap"}:
                    warnings.append(f"Non-standard calendar '{calendar}' detected; verify day-of-year climatologies carefully.")

            vars_summary: list[dict[str, Any]] = []
            all_names = set(ds.data_vars) | set(ds.coords)
            for vname, da in ds.data_vars.items():
                attrs = dict(da.attrs)
                sem = _infer_semantic(vname, attrs)
                units = attrs.get("units")
                if not units and not vname.upper().endswith("_QC"):
                    warnings.append(f"Variable '{vname}' is missing CF 'units' attribute.")
                if preview:
                    stats = {"count": int(da.size), "missing_count": None, "missing_pct": None}
                elif np.issubdtype(da.dtype, np.number):
                    stats = _summarize_numeric_array(np.asarray(da.values, dtype=float))
                else:
                    stats = {"count": int(da.size), "missing_count": 0, "missing_pct": 0.0, "min": None, "max": None, "mean": None}

                qc_var = f"{vname}_QC" if f"{vname}_QC" in all_names else (f"{vname}_qc" if f"{vname}_qc" in all_names else None)
                vars_summary.append({
                    "name": vname,
                    "dims": list(da.dims),
                    "shape": list(da.shape),
                    "dtype": str(da.dtype),
                    "units": units,
                    "standard_name": attrs.get("standard_name"),
                    "long_name": attrs.get("long_name"),
                    "meaning": sem["meaning"],
                    "suggested_cmap": sem["suggested_cmap"],
                    "has_qc_variable": qc_var is not None,
                    "qc_variable": qc_var,
                    **stats,
                })

            coords_meta = {
                cname: {
                    "dims": list(c.dims),
                    "size": int(c.size),
                    "units": c.attrs.get("units"),
                    "standard_name": c.attrs.get("standard_name"),
                }
                for cname, c in ds.coords.items()
            }

            coord_values: dict[str, list[Any]] = {}
            if time_name and time_name in ds.coords:
                coord_values["time"] = [str(v)[:16] for v in np.asarray(ds[time_name].values).flat[:120]]
            v_coord = vertical.get("name")
            if v_coord and v_coord in ds.coords:
                v_arr = np.asarray(ds[v_coord].values, dtype=float).ravel()
                coord_values["vertical"] = [round(float(z), 2) for z in v_arr[:120] if np.isfinite(z)]
            if lat_name and lat_name in ds.coords and ds[lat_name].ndim == 1:
                la = np.asarray(ds[lat_name].values, dtype=float)
                coord_values["lat"] = [round(float(x), 3) for x in la[:160] if np.isfinite(x)]
            if lon_name and lon_name in ds.coords and ds[lon_name].ndim == 1:
                lo = np.asarray(ds[lon_name].values, dtype=float)
                coord_values["lon"] = [round(float(x), 3) for x in lo[:200] if np.isfinite(x)]

            info = {
                "format": "netcdf",
                "dimensions": {k: int(v) for k, v in ds.sizes.items()},
                "coordinates": coords_meta,
                "coord_values": coord_values,
                "grid_geometry": geometry,
                "vertical_coordinate": vertical,
                "time_coverage": time_cov,
                "calendar": str(calendar) if calendar else None,
                "spatial_bounds": spatial_bounds,
                "global_attributes": {k: str(v)[:300] for k, v in ds.attrs.items()},
                "variables": vars_summary,
                "warnings": warnings,
            }
        finally:
            ds.close()

    # Deduplicate warnings while preserving order
    dedup_warnings = list(dict.fromkeys(warnings))
    summary = {
        "file": path.name,
        "path": str(path),
        "bytes": path.stat().st_size,
        "sha256": None if preview else sha256_file(path),
        "grid_geometry": info["grid_geometry"],
        "vertical_kind": info["vertical_coordinate"]["kind"],
        "variable_count": len(info["variables"]),
        "dimensions": info["dimensions"],
        "spatial_bounds": info["spatial_bounds"],
        "time_coverage": info["time_coverage"],
        "calendar": info["calendar"],
    }
    if preview:
        return {"action": "inspect", "status": "ok", "summary": summary, "metadata": info, "warnings": dedup_warnings}
    manifest = write_manifest(
        create_run_dir(cwd=cwd),
        "inspect",
        {"path": str(path)},
        inputs=[path],
        summary=summary,
        warnings=dedup_warnings,
    )
    return {
        "action": "inspect",
        "status": "ok",
        "summary": summary,
        "metadata": info,
        "warnings": dedup_warnings,
        "manifest": manifest,
    }


def _classify_header(ds: xr.Dataset, path: Path) -> dict[str, Any]:
    """Read only CF coordinate/variable headers without loading data values or creating run artifacts."""
    all_vars = set(ds.data_vars) | set(ds.coords)
    has_argo_adj = {"PRES_ADJUSTED", "TEMP_ADJUSTED", "PSAL_ADJUSTED"}.issubset(all_vars)
    has_argo_raw = {"PRES", "TEMP", "PSAL"}.issubset(all_vars)
    is_argo = has_argo_adj or has_argo_raw

    lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
    lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
    time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
    vert = classify_vertical_coordinate(ds)
    vert_name = vert.get("name")

    vars_meta: list[dict[str, Any]] = []
    for vname, da in ds.data_vars.items():
        if str(vname).upper().endswith("_QC"):
            continue
        vars_meta.append({
            "name": str(vname),
            "dims": [str(d) for d in da.dims],
            "units": str(da.attrs.get("units")) if da.attrs.get("units") else None,
        })

    var_names = [v["name"] for v in vars_meta]
    low_vars = {v.lower() for v in var_names}
    flag_suffixes = ("_qartod_flag", "_range_fail", "_spike_fail", "_flatline_fail", "_qc_flag")
    flag_vars = [v for v in var_names if v.lower().endswith(flag_suffixes)]
    non_flag_vars = [v for v in vars_meta if not v["name"].lower().endswith(flag_suffixes)]

    stem_low = path.stem.lower()
    attrs_title = str(ds.attrs.get("title") or "").lower()
    is_derived_qc = bool(
        stem_low.startswith("qc_")
        or "oceandsh_qc_source" in ds.attrs
        or "qartod qc screening" in attrs_title
        or (len(flag_vars) > 0 and len(non_flag_vars) <= 1)
    )
    is_derived_subset = bool(
        not is_derived_qc
        and (stem_low.startswith("subset_") or "oceandsh_subset_source" in ds.attrs)
    )
    is_derived = is_derived_qc or is_derived_subset
    flag_only = bool(len(var_names) > 0 and len(non_flag_vars) == 0)

    has_currents = bool(low_vars & {"u", "uo", "u_vel", "ugos"}) and bool(low_vars & {"v", "vo", "v_vel", "vgos"})
    has_time = bool(time_name and int(ds.sizes.get(time_name, 0)) > 1)
    has_depth = bool(vert_name and int(ds.sizes.get(vert_name, 0)) > 1 and not is_argo)
    has_latlon = bool(lat_name and lon_name)

    spatial_vars = [v for v in non_flag_vars if lat_name in v["dims"] and lon_name in v["dims"]]
    spatial_names = [v["name"].lower() for v in spatial_vars]
    is_hindcast = bool(
        not is_derived_qc
        and not is_argo
        and len(spatial_vars) >= 2
        and (
            (any(n.startswith("obs") for n in spatial_names) and any(n.startswith("model") for n in spatial_names))
            or any(tok in n for n in spatial_names for tok in ("model_", "forecast", "xihe", "wenhai", "hycom"))
        )
    )

    v_label = "1 var" if len(var_names) == 1 else f"{len(var_names)} vars"
    if is_derived_qc:
        kind = "derived_qc"
        role = "derived_qc"
        qc_target = non_flag_vars[0]["name"] if non_flag_vars else (var_names[0] if var_names else "")
        summary_badge = f"QC · {qc_target}" if qc_target else "QC Flags"
    elif is_argo:
        kind = "argo"
        role = "argo"
        mode_tag = "Adjusted" if has_argo_adj else "Real-time"
        summary_badge = f"Argo ({mode_tag})"
    elif is_hindcast:
        kind = "hindcast"
        role = "hindcast"
        f_label = "1 field" if len(spatial_vars) == 1 else f"{len(spatial_vars)} fields"
        summary_badge = f"Hindcast · {f_label}"
    elif has_latlon and has_depth and has_time:
        kind = "grid_4d"
        role = "derived_subset" if is_derived_subset else "grid"
        summary_badge = f"4D Grid · {v_label}"
    elif has_latlon and (has_depth or has_time):
        kind = "grid_3d"
        role = "derived_subset" if is_derived_subset else "grid"
        summary_badge = f"3D Grid · {v_label}"
    elif has_latlon:
        kind = "grid_2d"
        role = "derived_subset" if is_derived_subset else "grid"
        summary_badge = f"2D Grid · {v_label}"
    elif time_name:
        kind = "timeseries"
        role = "derived_subset" if is_derived_subset else "timeseries"
        steps = int(ds.sizes.get(time_name, 0))
        summary_badge = f"Series · {steps} steps"
    else:
        kind = "tabular"
        role = "derived_subset" if is_derived_subset else "other"
        summary_badge = f"Dataset · {v_label}"

    # Hint origin from path or attributes
    norm_path = str(path).replace("\\", "/").lower()
    if is_derived_qc:
        origin_hint = "derived_qc"
    elif is_derived_subset:
        origin_hint = "derived_subset"
    elif "/data/ocean/benchmark/" in norm_path or "synthetic" in attrs_title or "synthetic" in stem_low:
        origin_hint = "benchmark"
    elif "/data/ocean/noaa/" in norm_path or stem_low.startswith(("noaa_oisst", "noaa_ersst")):
        origin_hint = "noaa"
    elif "/data/ocean/argo/" in norm_path or is_argo:
        origin_hint = "argo"
    else:
        origin_hint = "local"

    display_label = None
    if is_derived_qc and non_flag_vars:
        display_label = f"qc({non_flag_vars[0]['name']})"
    elif is_derived_subset and non_flag_vars:
        short_vars = ",".join(v["name"] for v in non_flag_vars[:2])
        if len(non_flag_vars) > 2:
            short_vars += f"+{len(non_flag_vars) - 2}"
        display_label = f"subset({short_vars})"

    return {
        "path": str(path),
        "kind": kind,
        "role": role,
        "is_derived": is_derived,
        "flag_only": flag_only,
        "origin_hint": origin_hint,
        "display_label": display_label,
        "summary_badge": summary_badge,
        "dimensions": {str(k): int(v) for k, v in ds.sizes.items()},
        "variables": vars_meta[:24],
        "variable_count": len(vars_meta),
        "has_time": has_time,
        "has_depth": has_depth,
        "has_currents": has_currents,
        "has_latlon": has_latlon,
        "has_argo_adjusted": has_argo_adj,
        "has_argo_raw": has_argo_raw,
        "vertical_kind": vert.get("kind"),
        "vertical_name": vert_name,
    }


def scan_dataset_headers(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Batch-read NetCDF headers for workspace indexing without reading heavy arrays or creating manifests."""
    raw_paths = params.get("paths") or []
    headers: dict[str, Any] = {}
    for raw_p in raw_paths[:90]:
        try:
            p = resolve_input_path(str(raw_p), cwd=cwd)
            if p.suffix.lower() not in {".nc", ".nc4", ".cdf", ".h5", ".hdf5"}:
                continue
            ds = open_netcdf_dataset(p)
            try:
                headers[str(raw_p)] = _classify_header(ds, p)
            finally:
                ds.close()
        except Exception as exc:  # noqa: BLE001
            headers[str(raw_p)] = {"kind": "unreadable", "summary_badge": "Header error", "error": str(exc), "variables": []}
    return {
        "action": "scan_headers",
        "status": "ok",
        "headers": headers,
        "warnings": [],
    }
