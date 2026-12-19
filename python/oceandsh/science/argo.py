"""TEOS-10 Argo hydrographic profile analysis (SA, CT, sigma0, N^2, MLD, ILD, BLT, OHC)."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import gsw
import numpy as np

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path


CP0 = 3991.86795711963  # TEOS-10 specific heat capacity [J kg^-1 K^-1]


def _pick_argo_var(ds, adj_name: str, raw_name: str, allow_raw: bool, warnings: list[str], profile_index: int) -> tuple[str, bool]:
    if adj_name in ds:
        arr = np.asarray(ds[adj_name].values, dtype=float)
        if arr.ndim == 2:
            arr = arr[profile_index]
        if np.any(np.isfinite(arr)):
            return adj_name, True
    if not allow_raw:
        raise ValueError(
            f"Adjusted variable '{adj_name}' is unavailable or all-NaN. "
            "Pass allow_raw=true explicitly to analyze unadjusted real-time variables."
        )
    if raw_name not in ds:
        raise ValueError(f"Neither '{adj_name}' nor '{raw_name}' found in Argo file.")
    warnings.append(f"Using unadjusted '{raw_name}' instead of '{adj_name}' per explicit allow_raw=true.")
    return raw_name, False


def _qc_mask(ds, var_name: str, accepted_flags: set[str], shape: tuple[int, ...]) -> np.ndarray:
    qc_name = f"{var_name}_QC"
    if qc_name not in ds:
        return np.ones(shape, dtype=bool)
    raw = np.asarray(ds[qc_name].values)
    mask = np.zeros(raw.shape, dtype=bool)
    for idx, val in np.ndenumerate(raw):
        code = val.decode("utf-8", errors="ignore").strip() if isinstance(val, (bytes, np.bytes_)) else str(val).strip()
        mask[idx] = code in accepted_flags
    return mask


def compute_argo_profile(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Analyze an Argo NetCDF profile using TEOS-10 equations and strict QC filtering."""
    path = resolve_input_path(params["path"], cwd=cwd)
    profile_index = int(params.get("profile_index") or 0)
    allow_raw = bool(params.get("allow_raw", False))
    accepted_qc = {str(x).strip() for x in (params.get("accepted_qc") or ["1", "2"])}
    ref_p = float(params.get("ref_pressure_dbar", 10.0))
    sigma_thresh = float(params.get("density_threshold", 0.03))
    temp_thresh = float(params.get("temp_threshold", 0.2))
    if not np.isfinite([ref_p, sigma_thresh, temp_thresh]).all() or min(sigma_thresh, temp_thresh) <= 0:
        raise ValueError("Specify finite reference pressure and positive density and temperature thresholds.")

    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        p_var, p_adj = _pick_argo_var(ds, "PRES_ADJUSTED", "PRES", allow_raw, warnings, profile_index)
        t_var, t_adj = _pick_argo_var(ds, "TEMP_ADJUSTED", "TEMP", allow_raw, warnings, profile_index)
        s_var, s_adj = _pick_argo_var(ds, "PSAL_ADJUSTED", "PSAL", allow_raw, warnings, profile_index)

        p_all = np.asarray(ds[p_var].values, dtype=float)
        t_all = np.asarray(ds[t_var].values, dtype=float)
        s_all = np.asarray(ds[s_var].values, dtype=float)

        if p_all.ndim == 2:
            if not (0 <= profile_index < p_all.shape[0]):
                raise IndexError(f"profile_index={profile_index} out of bounds for {p_all.shape[0]} profiles.")
            p_raw = p_all[profile_index]
            t_raw = t_all[profile_index]
            s_raw = s_all[profile_index]
            qc_p = _qc_mask(ds, p_var, accepted_qc, p_all.shape)[profile_index]
            qc_t = _qc_mask(ds, t_var, accepted_qc, t_all.shape)[profile_index]
            qc_s = _qc_mask(ds, s_var, accepted_qc, s_all.shape)[profile_index]
        else:
            p_raw, t_raw, s_raw = p_all, t_all, s_all
            qc_p = _qc_mask(ds, p_var, accepted_qc, p_all.shape)
            qc_t = _qc_mask(ds, t_var, accepted_qc, t_all.shape)
            qc_s = _qc_mask(ds, s_var, accepted_qc, s_all.shape)

        if "LATITUDE" not in ds or "LONGITUDE" not in ds:
            raise ValueError("TEOS-10 requires station LATITUDE and LONGITUDE.")
        lat = float(np.asarray(ds["LATITUDE"].values).flat[profile_index])
        lon = float(np.asarray(ds["LONGITUDE"].values).flat[profile_index])
        if not (-90 <= lat <= 90 and -180 <= lon <= 360):
            raise ValueError("Invalid Argo station coordinates.")
        for name in (p_var, t_var, s_var):
            if f"{name}_QC" not in ds:
                warnings.append(f"No {name}_QC flags. Finite data used without flag filtering.")

        valid = np.isfinite(p_raw) & np.isfinite(t_raw) & np.isfinite(s_raw) & qc_p & qc_t & qc_s & (p_raw >= 0.0)
        if int(np.sum(valid)) < 4:
            raise ValueError("Fewer than 4 valid QC-passed levels remain in selected Argo profile.")

        p = p_raw[valid]
        t = t_raw[valid]
        sp = s_raw[valid]
        order = np.argsort(p)
        p, t, sp = p[order], t[order], sp[order]

        if np.any(np.diff(p) <= 0):
            raise ValueError("Duplicate pressures after QC. Resolve duplicate levels before computing stratification.")
        if ref_p < p[0] or ref_p >= p[-1]:
            raise ValueError("Reference pressure must be inside the valid profile.")
        sa = gsw.SA_from_SP(sp, p, lon, lat)
        ct = gsw.CT_from_t(sa, t, p)
        sigma0 = gsw.sigma0(sa, ct)
        rho = gsw.rho(sa, ct, p)
        z = -gsw.z_from_p(p, lat)  # positive downward depth [m]

        n2, p_mid = gsw.Nsquared(sa, ct, p, lat=lat)

        # Interpolate at the requested reference pressure, including the segment
        # from that reference to the first deeper sample in the crossing search.
        def crossing(profile, delta, absolute=False):
            ref = np.interp(ref_p, p, profile)
            start = np.searchsorted(p, ref_p, side="right")
            p_prev, v_prev = ref_p, 0.0
            for pressure, value in zip(p[start:], profile[start:]):
                diff = value - ref
                if diff >= delta or (absolute and diff <= -delta):
                    target = np.copysign(delta, diff)
                    fraction = (target - v_prev) / (diff - v_prev)
                    return float(p_prev + fraction * (pressure - p_prev)), True
                p_prev, v_prev = pressure, diff
            return float(p[-1]), False

        mld_dbar, density_crossed = crossing(sigma0, sigma_thresh)
        ild_dbar, temperature_crossed = crossing(ct, temp_thresh, absolute=True)
        if not density_crossed:
            warnings.append("Density threshold not reached. MLD is a lower bound at the last valid level.")
        if not temperature_crossed:
            warnings.append("Temperature threshold not reached. ILD is a lower bound at the last valid level.")
        mld_m = float(-gsw.z_from_p(mld_dbar, lat))
        ild_m = float(-gsw.z_from_p(ild_dbar, lat))
        blt_m = max(0.0, ild_m - mld_m)

        # Thermocline depth = depth of max |dCT/dz|
        d_ct = np.abs(np.gradient(ct, z))
        thermocline_m = float(z[int(np.argmax(d_ct))])

        # Upper Ocean Heat Content 0-300m & 0-700m [GJ m^-2] relative to T_ref = 0 deg C
        # Only compute when the observed profile spans at least 95% of the layer depth
        def _ohc(max_depth: float) -> float | None:
            if float(z[-1]) < 0.95 * max_depth:
                return None
            z_grid = np.arange(0.0, max_depth + 1.0, 1.0)
            t_interp = np.interp(z_grid, z, ct)
            rho_interp = np.interp(z_grid, z, rho)
            from scipy.integrate import trapezoid
            ohc_j = float(trapezoid(rho_interp * CP0 * t_interp, z_grid))
            return round(ohc_j / 1e9, 4)

        ohc_300 = _ohc(300.0)
        ohc_700 = _ohc(700.0)

        dyn_height = gsw.geo_strf_dyn_height(sa, ct, p, p_ref=float(p[-1]))

        summary = {
            "profile_index": profile_index,
            "profile_count": int(p_all.shape[0]) if p_all.ndim == 2 else 1,
            "lat": round(lat, 4),
            "lon": round(lon, 4),
            "station": {"lat": round(lat, 4), "lon": round(lon, 4), "label": f"Argo ({lat:.2f}, {lon:.2f})"},
            "adjusted_used": p_adj and t_adj and s_adj,
            "accepted_qc": sorted(accepted_qc),
            "valid_levels": int(p.size),
            "max_profile_depth_m": round(float(z[-1]), 1),
            "pressure_range_dbar": [round(float(p[0]), 2), round(float(p[-1]), 2)],
            "ref_pressure_dbar": ref_p,
            "mld_lower_bound": not density_crossed,
            "ild_lower_bound": not temperature_crossed,
            "mld_dbar": round(mld_dbar, 2),
            "mld_m": round(mld_m, 2),
            "ild_m": round(ild_m, 2),
            "blt_m": round(blt_m, 2) if density_crossed and temperature_crossed else None,
            "thermocline_m": round(thermocline_m, 2),
            "surface_ct_c": round(float(ct[0]), 3),
            "surface_sa_gkg": round(float(sa[0]), 3),
            "surface_sigma0": round(float(sigma0[0]), 3),
            "max_n2_s2": round(float(np.nanmax(n2)), 6),
            "ohc_ref_temp_c": 0.0,
            "ohc_0_300m_gj_m2": ohc_300,
            "ohc_0_700m_gj_m2": ohc_700,
            "surface_dyn_height_m2_s2": round(float(dyn_height[0]), 4),
        }

        profile_arrays = {
            "p": p,
            "z": z,
            "t": t,
            "sp": sp,
            "sa": sa,
            "ct": ct,
            "sigma0": sigma0,
            "n2": n2,
            "p_mid": p_mid,
            "mld_dbar": mld_dbar,
            "ild_dbar": ild_dbar,
            "thermocline_dbar": float(p[int(np.argmax(d_ct))]),
        }
    finally:
        ds.close()

    return {
        "run_dir": run_dir,
        "path": path,
        "summary": summary,
        "arrays": profile_arrays,
        "warnings": warnings,
    }


def analyze_argo(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Run TEOS-10 Argo analysis and optionally generate hydrographic & T-S figures."""
    res = compute_argo_profile(params, cwd=cwd)
    run_dir: Path = res["run_dir"]
    outputs: list[Path] = []
    artifacts: dict[str, str] = {}

    if params.get("plot", True):
        from ..plotting.profiles import render_argo_figures

        fig_png, fig_pdf, ts_png, ts_pdf = render_argo_figures(res["arrays"], res["summary"], run_dir)
        outputs.extend([fig_png, fig_pdf, ts_png, ts_pdf])
        artifacts = {
            "figure_png": str(fig_png.resolve()),
            "figure_pdf": str(fig_pdf.resolve()),
            "ts_figure_png": str(ts_png.resolve()),
            "ts_figure_pdf": str(ts_pdf.resolve()),
        }

    manifest = write_manifest(
        run_dir,
        "argo",
        params,
        inputs=[res["path"]],
        outputs=outputs,
        summary=res["summary"],
        warnings=res["warnings"],
    )
    return {
        "action": "argo",
        "status": "ok",
        "summary": res["summary"],
        "artifacts": artifacts,
        "warnings": res["warnings"],
        "manifest": manifest,
    }
