"""IOOS QARTOD non-destructive ocean data quality control engine."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import gsw
import numpy as np
import xarray as xr

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path, save_netcdf_dataset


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

        # 3. Climatology / robust 3.5-sigma regional outlier screen on in-range data
        in_range = valid_pos & (~range_mask)
        clim_mask = np.zeros_like(missing_mask, dtype=bool)
        if np.sum(in_range) >= 8:
            med = float(np.median(arr[in_range]))
            mad = float(np.median(np.abs(arr[in_range] - med)))
            robust_sd = max(1.4826 * mad, 1e-6)
            clim_mask[in_range] = np.abs(arr[in_range] - med) > 4.5 * robust_sd

        # 4. Neighbor spike test along last spatial/sequential axis
        spike_mask = np.zeros_like(missing_mask, dtype=bool)
        if arr.shape[-1] >= 3:
            cleaned = np.where(valid_pos & (~range_mask), arr, np.nan)
            left = np.roll(cleaned, 1, axis=-1)
            right = np.roll(cleaned, -1, axis=-1)
            neighbor_mean = 0.5 * (left + right)
            diff = np.abs(cleaned - neighbor_mean)
            # Exclude edges
            slicer = [slice(None)] * arr.ndim
            slicer[-1] = 0
            diff[tuple(slicer)] = np.nan
            slicer[-1] = -1
            diff[tuple(slicer)] = np.nan
            valid_diff = diff[np.isfinite(diff)]
            if valid_diff.size >= 5:
                med_d = float(np.median(valid_diff))
                mad_d = float(np.median(np.abs(valid_diff - med_d)))
                thresh = max(spike_sigma * max(1.4826 * mad_d, 1e-6), 0.1 * (upper - lower) * 0.2)
                spike_mask = np.isfinite(diff) & (diff > thresh)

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

        # 6. Hydrostatic density inversion check (N^2 < 0) if T, S, P exist
        inversions = 0
        if all(k in ds for k in ("TEMP_ADJUSTED", "PSAL_ADJUSTED", "PRES_ADJUSTED")) or all(k in ds for k in ("TEMP", "PSAL", "PRES")):
            t_k = "TEMP_ADJUSTED" if "TEMP_ADJUSTED" in ds else "TEMP"
            s_k = "PSAL_ADJUSTED" if "PSAL_ADJUSTED" in ds else "PSAL"
            p_k = "PRES_ADJUSTED" if "PRES_ADJUSTED" in ds else "PRES"
            t_v = np.asarray(ds[t_k].values, dtype=float).ravel()
            s_v = np.asarray(ds[s_k].values, dtype=float).ravel()
            p_v = np.asarray(ds[p_k].values, dtype=float).ravel()
            ok = np.isfinite(t_v) & np.isfinite(s_v) & np.isfinite(p_v)
            if np.sum(ok) >= 3:
                sa = gsw.SA_from_SP(s_v[ok], p_v[ok], 0.0, 0.0)
                ct = gsw.CT_from_t(sa, t_v[ok], p_v[ok])
                n2, _ = gsw.Nsquared(sa, ct, p_v[ok])
                inversions = int(np.sum(n2 < -1e-6))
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
            out_nc = save_netcdf_dataset(flagged_ds, run_dir / f"qc_{path.stem}.nc")

        summary = {
            "variable": var_name,
            "units": units,
            "bounds": [round(lower, 4), round(upper, 4)],
            "total": total,
            "pass_count": n_pass,
            "suspect_count": n_suspect,
            "fail_count": n_fail,
            "missing_count": n_missing,
            "pass_pct": round(100.0 * n_pass / total, 2),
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

    outputs = [out_nc] if out_nc else []
    manifest = write_manifest(
        run_dir,
        "quality",
        params,
        inputs=[path],
        outputs=outputs,
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "quality",
        "status": "ok",
        "summary": summary,
        "artifacts": {"dataset_nc": str(out_nc.resolve())} if out_nc else {},
        "warnings": warnings,
        "manifest": manifest,
    }
