"""IOOS QARTOD non-destructive ocean data quality control engine."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import gsw
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path, save_netcdf_dataset
from ..data.inspect import LAT_ALIASES, LON_ALIASES, find_coord_name
from ..plotting.coastlines import draw_land_mask
from ..plotting.fields import _robust_limits
from ..plotting.style import apply_editorial_style, apply_geo_ticks, format_units, pick_cmap, save_figure_pair


PHYSICAL_DEFAULTS: dict[str, tuple[float, float]] = {
    "sst": (-2.5, 40.0),
    "temp": (-2.5, 40.0),
    "thetao": (-2.5, 40.0),
    "sss": (0.0, 45.0),
    "psal": (0.0, 45.0),
    "so": (0.0, 45.0),
    "ssh": (-4.0, 4.0),
    "zos": (-4.0, 4.0),
    "u": (-5.0, 5.0),
    "v": (-5.0, 5.0),
    "o2": (0.0, 18.0),
    "doxy": (0.0, 500.0),
    "chl": (0.0, 100.0),
}


def _default_bounds(var_name: str, units: str | None) -> tuple[float | None, float | None]:
    low = var_name.lower()
    if units and "k" == units.strip().lower() and ("sst" in low or "temp" in low):
        return (270.65, 313.15)
    for key, bounds in PHYSICAL_DEFAULTS.items():
        if key in low:
            return bounds
    return (None, None)


def _decode_qc_codes(arr: np.ndarray) -> dict[str, int]:
    counts: dict[str, int] = {}
    for val in arr.flat:
        if isinstance(val, (bytes, np.bytes_)):
            k = val.decode("utf-8", errors="ignore").strip() or "blank"
        else:
            k = str(val).strip() or "blank"
        counts[k] = counts.get(k, 0) + 1
    return counts


def run_quality_control(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Run IOOS QARTOD quality screening without mutating the source dataset."""
    path = resolve_input_path(params["path"], cwd=cwd)
    var_name = str(params.get("variable") or "").strip()
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        if not var_name:
            var_name = next((v for v in ds.data_vars if not v.upper().endswith("_QC")), "")
        if var_name not in ds.data_vars:
            raise ValueError(f"Variable '{var_name}' not found in {path.name}.")

        da = ds[var_name]
        arr = np.asarray(da.values, dtype=float)
        total = int(arr.size)
        if total == 0:
            raise ValueError(f"Variable '{var_name}' is empty.")

        units = da.attrs.get("units")
        def_low, def_high = _default_bounds(var_name, units)
        lower = float(params["lower"]) if params.get("lower") is not None else def_low
        upper = float(params["upper"]) if params.get("upper") is not None else def_high
        if lower is None or upper is None:
            finite = arr[np.isfinite(arr)]
            if finite.size:
                mu, sd = float(np.mean(finite)), float(np.std(finite))
                lower = mu - 5.0 * max(sd, 1e-6)
                upper = mu + 5.0 * max(sd, 1e-6)
                warnings.append("No variable-specific physical bounds found; used 5-sigma fallback range.")
            else:
                lower, upper = -1e9, 1e9

        spike_sigma = float(params.get("spike_sigma") or 4.0)
        flatline_n = int(params.get("flatline_n") or 4)

        # 1. Missing / NaN
        missing_mask = ~np.isfinite(arr)
        # 2. Gross range
        range_mask = np.zeros_like(missing_mask, dtype=bool)
        valid_pos = ~missing_mask
        range_mask[valid_pos] = (arr[valid_pos] < lower) | (arr[valid_pos] > upper)

        # 3. Climatology / robust outlier screen computed per depth/time spatial slice (never mixing depths)
        in_range = valid_pos & (~range_mask)
        clim_mask = np.zeros_like(missing_mask, dtype=bool)
        if arr.ndim >= 3:
            for idx in np.ndindex(*arr.shape[:-2]):
                sl_valid = in_range[idx]
                if np.sum(sl_valid) >= 8:
                    sl_vals = arr[idx][sl_valid]
                    med = float(np.median(sl_vals))
                    mad = float(np.median(np.abs(sl_vals - med)))
                    robust_sd = max(1.4826 * mad, 1e-6)
                    sl_clim = np.zeros_like(sl_valid, dtype=bool)
                    sl_clim[sl_valid] = np.abs(sl_vals - med) > 4.5 * robust_sd
                    clim_mask[idx] = sl_clim
        elif np.sum(in_range) >= 8:
            med = float(np.median(arr[in_range]))
            mad = float(np.median(np.abs(arr[in_range] - med)))
            robust_sd = max(1.4826 * mad, 1e-6)
            clim_mask[in_range] = np.abs(arr[in_range] - med) > 4.5 * robust_sd

        # 4. IOOS QARTOD 3-point spike test along zonal (-1) and meridional (-2) axes
        # Uses |x[i] - 0.5*(x[i-1]+x[i+1])| - 0.5*|x[i+1]-x[i-1]| to prevent neighbor bleed.
        spike_mask = np.zeros_like(missing_mask, dtype=bool)
        cleaned = np.where(valid_pos & (~range_mask), arr, np.nan)
        spike_axes = [-1] + ([-2] if arr.ndim >= 2 and arr.shape[-2] >= 3 else [])
        for ax in spike_axes:
            if arr.shape[ax] < 3:
                continue
            left = np.roll(cleaned, 1, axis=ax)
            right = np.roll(cleaned, -1, axis=ax)
            neighbor_mean = 0.5 * (left + right)
            diff = np.maximum(0.0, np.abs(cleaned - neighbor_mean) - 0.5 * np.abs(right - left))
            slicer = [slice(None)] * arr.ndim
            slicer[ax] = 0
            diff[tuple(slicer)] = np.nan
            slicer[ax] = -1
            diff[tuple(slicer)] = np.nan
            valid_diff = diff[np.isfinite(diff)]
            if valid_diff.size >= 5:
                med_d = float(np.median(valid_diff))
                mad_d = float(np.median(np.abs(valid_diff - med_d)))
                thresh = max(spike_sigma * max(1.4826 * mad_d, 1e-6), 0.1 * (upper - lower) * 0.2)
                spike_mask |= np.isfinite(diff) & (diff > thresh)

        # 5. Flat-line / stuck sensor test for 1D series
        flatline_mask = np.zeros_like(missing_mask, dtype=bool)
        if arr.ndim == 1 and arr.size >= flatline_n:
            run_len = 1
            for i in range(1, arr.size):
                if np.isfinite(arr[i]) and np.isfinite(arr[i - 1]) and abs(arr[i] - arr[i - 1]) < 1e-9:
                    run_len += 1
                    if run_len >= flatline_n:
                        flatline_mask[i - flatline_n + 1 : i + 1] = True
                else:
                    run_len = 1

        # 6. Hydrostatic density inversion check (N^2 < 0) per Argo profile (never across profiles)
        inversions = 0
        if all(k in ds for k in ("TEMP_ADJUSTED", "PSAL_ADJUSTED", "PRES_ADJUSTED")) or all(k in ds for k in ("TEMP", "PSAL", "PRES")):
            t_k = "TEMP_ADJUSTED" if "TEMP_ADJUSTED" in ds else "TEMP"
            s_k = "PSAL_ADJUSTED" if "PSAL_ADJUSTED" in ds else "PSAL"
            p_k = "PRES_ADJUSTED" if "PRES_ADJUSTED" in ds else "PRES"
            t_arr = np.asarray(ds[t_k].values, dtype=float)
            s_arr = np.asarray(ds[s_k].values, dtype=float)
            p_arr = np.asarray(ds[p_k].values, dtype=float)
            profiles_iter = range(p_arr.shape[0]) if p_arr.ndim >= 2 else [None]
            for prof_idx in profiles_iter:
                t_v = t_arr[prof_idx] if prof_idx is not None else t_arr
                s_v = s_arr[prof_idx] if prof_idx is not None else s_arr
                p_v = p_arr[prof_idx] if prof_idx is not None else p_arr
                t_v, s_v, p_v = np.ravel(t_v), np.ravel(s_v), np.ravel(p_v)
                ok = np.isfinite(t_v) & np.isfinite(s_v) & np.isfinite(p_v)
                if np.sum(ok) >= 3:
                    sa = gsw.SA_from_SP(s_v[ok], p_v[ok], 0.0, 0.0)
                    ct = gsw.CT_from_t(sa, t_v[ok], p_v[ok])
                    n2, _ = gsw.Nsquared(sa, ct, p_v[ok])
                    inversions += int(np.sum(n2 < -1e-6))
            if inversions > 0:
                warnings.append(f"Detected {inversions} hydrostatically unstable vertical intervals (N^2 < -1e-6 s^-2).")

        # 7. Existing Argo *_QC breakdown
        argo_qc_counts = None
        for cand in (f"{var_name}_QC", f"{var_name}_qc"):
            if cand in ds:
                argo_qc_counts = _decode_qc_codes(np.asarray(ds[cand].values))

        # Overall QARTOD flag: 1=PASS, 3=SUSPECT, 4=FAIL, 9=MISSING
        qartod = np.ones(arr.shape, dtype=np.int8)
        qartod[clim_mask | flatline_mask] = 3
        qartod[range_mask | spike_mask] = 4
        qartod[missing_mask] = 9

        n_pass = int(np.sum(qartod == 1))
        n_suspect = int(np.sum(qartod == 3))
        n_fail = int(np.sum(qartod == 4))
        n_missing = int(np.sum(qartod == 9))
        n_valid = n_pass + n_suspect + n_fail
        pass_pct = round(100.0 * n_pass / max(n_valid, 1), 2)
        coverage_pct = round(100.0 * n_valid / max(total, 1), 2)

        out_nc = None
        if params.get("export_flagged", True):
            flagged_ds = xr.Dataset(
                {
                    var_name: da,
                    f"{var_name}_qartod_flag": (da.dims, qartod, {"flag_values": [1, 3, 4, 9], "flag_meanings": "PASS SUSPECT FAIL MISSING"}),
                    f"{var_name}_range_fail": (da.dims, range_mask.astype(np.int8)),
                    f"{var_name}_spike_fail": (da.dims, spike_mask.astype(np.int8)),
                },
                coords=da.coords,
                attrs={"title": f"Non-destructive QARTOD QC screening for {path.name}", "source_file": str(path)},
            )
            safe_var = "".join(ch for ch in var_name.lower() if ch.isalnum() or ch == "_") or "var"
            out_nc = save_netcdf_dataset(flagged_ds, run_dir / f"qc_{safe_var}_{path.stem}.nc")

        fig_png: Path | None = None
        fig_pdf: Path | None = None
        lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
        lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
        if lat_name and lon_name and lat_name in da.dims and lon_name in da.dims:
            apply_editorial_style()
            t_idx = int(params.get("time_index") or 0)
            z_idx = int(params.get("depth_index") or 0)
            slicers = {}
            for d in da.dims:
                if d in {lat_name, lon_name}:
                    continue
                if str(d).lower() in {"time", "t"}:
                    slicers[d] = min(max(0, t_idx), da.sizes[d] - 1)
                else:
                    slicers[d] = min(max(0, z_idx), da.sizes[d] - 1)
            val_2d = np.asarray(da.isel(slicers).transpose(lat_name, lon_name).values, dtype=float)
            qc_da = xr.DataArray(qartod, dims=da.dims).isel(slicers).transpose(lat_name, lon_name)
            qc_2d = np.asarray(qc_da.values, dtype=np.int8)
            lons = np.asarray(ds[lon_name].values, dtype=float)
            lats = np.asarray(ds[lat_name].values, dtype=float)

            fig, ax = plt.subplots(figsize=(8.6, 5.4))
            lo, hi, _ = _robust_limits(val_2d)
            mesh = ax.pcolormesh(lons, lats, val_2d, shading="auto", cmap=pick_cmap(var_name), vmin=lo, vmax=hi, alpha=0.88, zorder=1)
            draw_land_mask(ax, float(np.min(lons)), float(np.max(lons)), float(np.min(lats)), float(np.max(lats)))

            fy, fx = np.where(qc_2d == 4)
            sy, sx = np.where(qc_2d == 3)
            if fx.size:
                ax.scatter(lons[fx], lats[fy], marker="X", s=85, color="#DC2626", edgecolor="#FFFFFF", linewidth=0.7, zorder=6, label=f"Fail ({fx.size})")
            if sx.size:
                ax.scatter(lons[sx], lats[sy], marker="^", s=65, color="#D97706", edgecolor="#FFFFFF", linewidth=0.7, zorder=5, label=f"Suspect ({sx.size})")
            if fx.size or sx.size:
                ax.legend(loc="lower right", fontsize=8.5)

            ax.set_xlim(float(np.min(lons)), float(np.max(lons)))
            ax.set_ylim(float(np.min(lats)), float(np.max(lats)))
            cbar = fig.colorbar(mesh, ax=ax, pad=0.025, extend="both", shrink=0.92)
            u_fmt = format_units(units)
            cbar.set_label(f"{var_name} [{u_fmt}]" if u_fmt else var_name)
            apply_geo_ticks(ax, float(np.mean(lats)))
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            slice_parts = [f"{k}[{v}]" for k, v in slicers.items()]
            slice_note = f"Mapped {', '.join(slice_parts)} · Volume Pass: " if slice_parts else "Valid Pass: "
            fig.suptitle(f"QARTOD Spatial Anomaly Map — {var_name}", x=0.125, y=0.985, ha="left", fontsize=12, fontweight="bold", color="#0F172A")
            fig.text(
                0.125,
                0.935,
                f"{slice_note}{n_pass}/{n_valid} ({pass_pct:.2f}%) | Suspect: {n_suspect} | Fail: {n_fail} | Masked/Land: {n_missing}",
                ha="left",
                fontsize=9,
                color="#475569",
            )
            fig.subplots_adjust(top=0.86)
            fig_png, fig_pdf = save_figure_pair(fig, run_dir, "figure")

        summary = {
            "variable": var_name,
            "units": units,
            "bounds": [round(lower, 4), round(upper, 4)],
            "total": total,
            "valid_total": n_valid,
            "coverage_pct": coverage_pct,
            "pass_count": n_pass,
            "suspect_count": n_suspect,
            "fail_count": n_fail,
            "missing_count": n_missing,
            "pass_pct": pass_pct,
            "checks": {
                "missing": n_missing,
                "gross_range": int(np.sum(range_mask)),
                "climatology_outlier": int(np.sum(clim_mask)),
                "spike": int(np.sum(spike_mask)),
                "flatline": int(np.sum(flatline_mask)),
                "density_inversions": inversions,
            },
            "argo_qc_counts": argo_qc_counts,
            "source_immutable": True,
        }
    finally:
        ds.close()

    outputs = [p for p in (out_nc, fig_png, fig_pdf) if p is not None]
    manifest = write_manifest(
        run_dir,
        "quality",
        params,
        inputs=[path],
        outputs=outputs,
        summary=summary,
        warnings=warnings,
        source_meta={"origin": "derived_qc", "variable": var_name, "source_file": path.name},
    )
    artifacts: dict[str, str] = {}
    if out_nc:
        artifacts["dataset_nc"] = str(out_nc.resolve())
    if fig_png:
        artifacts["figure_png"] = str(fig_png.resolve())
    if fig_pdf:
        artifacts["figure_pdf"] = str(fig_pdf.resolve())
    return {
        "action": "quality",
        "status": "ok",
        "summary": summary,
        "artifacts": artifacts,
        "warnings": warnings,
        "manifest": manifest,
    }
