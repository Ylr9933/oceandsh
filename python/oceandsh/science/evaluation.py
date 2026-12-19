"""Multi-model ocean forecast & hindcast evaluation with Taylor metrics and common-mask enforcement."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import numpy as np

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path
from ..data.inspect import LAT_ALIASES, find_coord_name


def _weighted_stats(obs: np.ndarray, mod: np.ndarray, w: np.ndarray, clim: np.ndarray | None) -> dict[str, float | int | None]:
    w_sum = float(np.sum(w))
    w_norm = w / w_sum

    obs_mean = float(np.sum(w_norm * obs))
    mod_mean = float(np.sum(w_norm * mod))
    diff = mod - obs

    bias = mod_mean - obs_mean
    mae = float(np.sum(w_norm * np.abs(diff)))
    mse = float(np.sum(w_norm * (diff ** 2)))
    rmse = float(np.sqrt(mse))

    obs_anom = obs - obs_mean
    mod_anom = mod - mod_mean
    std_obs = float(np.sqrt(np.sum(w_norm * (obs_anom ** 2))))
    std_mod = float(np.sqrt(np.sum(w_norm * (mod_anom ** 2))))
    crmse = float(np.sqrt(np.sum(w_norm * ((mod_anom - obs_anom) ** 2))))

    denom = std_obs * std_mod
    pearson_r = float(np.sum(w_norm * obs_anom * mod_anom) / denom) if denom > 1e-12 else None
    skill_score = float(1.0 - mse / max(std_obs ** 2, 1e-12))

    acc = None
    if clim is not None:
        o_c = obs - clim
        m_c = mod - clim
        d_acc = float(np.sqrt(np.sum(w_norm * o_c ** 2)) * np.sqrt(np.sum(w_norm * m_c ** 2)))
        if d_acc > 1e-12:
            acc = round(float(np.sum(w_norm * o_c * m_c) / d_acc), 4)

    return {
        "n_paired": int(obs.size),
        "bias": round(bias, 5),
        "mae": round(mae, 5),
        "rmse": round(rmse, 5),
        "centered_rmse": round(crmse, 5),
        "std_obs": round(std_obs, 5),
        "std_model": round(std_mod, 5),
        "std_ratio": round(std_mod / std_obs, 4) if std_obs > 1e-12 else None,
        "pearson_r": round(pearson_r, 4) if pearson_r is not None else None,
        "acc": acc,
        "skill_score": round(skill_score, 4) if std_obs > 1e-12 else None,
    }


def evaluate_forecasts(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Compare multiple ocean forecast/hindcast models against observations on aligned grids."""
    path = resolve_input_path(params["path"], cwd=cwd)
    obs_var = str(params.get("obs_var") or "obs_sst").strip()
    model_vars = [m.strip() for m in (params.get("model_vars") or []) if m.strip()]
    if not model_vars:
        raise ValueError("Specify at least one model variable in model_vars.")
    clim_var = str(params.get("clim_var") or "").strip() or None
    weight_var = str(params.get("weight_var") or "").strip() or None
    common_mask = bool(params.get("common_mask", True))

    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        if obs_var not in ds.data_vars:
            raise ValueError(f"Observation variable '{obs_var}' not found.")
        for mv in model_vars:
            if mv not in ds.data_vars:
                raise ValueError(f"Model variable '{mv}' not found.")

        if obs_var in model_vars or len(set(model_vars)) != len(model_vars):
            raise ValueError("Observation and model variables must be distinct.")
        obs = ds[obs_var]
        units = obs.attrs.get("units")
        if "synthetic" in str(ds.attrs.get("title", "")).lower():
            warnings.append("Synthetic hindcast benchmark. These scores do not measure real model skill.")

        def aligned(name, *, auxiliary=False, weight=False):
            if name not in ds.data_vars:
                raise ValueError(f"Variable '{name}' not found.")
            field = ds[name]
            if not set(field.dims) <= set(obs.dims) or (not auxiliary and set(field.dims) != set(obs.dims)):
                raise ValueError(f"Dimension mismatch for {name}: {field.dims} vs {obs.dims}. Align grids first.")
            if not weight:
                other_units = field.attrs.get("units")
                if units and other_units and units != other_units:
                    raise ValueError(f"Unit mismatch for {name}: {other_units} vs {units}. Convert units first.")
                if not units or not other_units:
                    warnings.append(f"Missing units: check {name} against {obs_var} before interpreting scores.")
            return np.asarray(field.broadcast_like(obs).transpose(*obs.dims).values, dtype=float)

        obs_arr = np.asarray(obs.values, dtype=float)
        mod_arrays = {mv: aligned(mv) for mv in model_vars}
        clim_arr = aligned(clim_var, auxiliary=True) if clim_var else None
        if weight_var:
            weights_full = aligned(weight_var, auxiliary=True, weight=True)
            weight_mode = f"variable:{weight_var}"
        else:
            lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
            if lat_name and lat_name in ds[obs_var].dims:
                lat_vals = np.asarray(ds[lat_name].values, dtype=float)
                ax = ds[obs_var].dims.index(lat_name)
                sh = [1] * obs_arr.ndim
                sh[ax] = lat_vals.size
                weights_full = np.broadcast_to(np.cos(np.deg2rad(np.clip(lat_vals, -89.9, 89.9))).reshape(sh), obs_arr.shape)
                weight_mode = f"cos({lat_name})"
            else:
                weights_full = np.ones_like(obs_arr, dtype=float)
                weight_mode = "uniform"
                warnings.append("No area weight variable or latitude axis found; using uniform weights.")

        shared_valid = np.isfinite(obs_arr) & np.isfinite(weights_full) & (weights_full > 0)
        if clim_arr is not None:
            shared_valid &= np.isfinite(clim_arr)

        if common_mask:
            for marr in mod_arrays.values():
                shared_valid &= np.isfinite(marr)

        metrics_by_model: dict[str, dict[str, Any]] = {}
        for mv, marr in mod_arrays.items():
            mask = shared_valid if common_mask else (shared_valid & np.isfinite(marr))
            if int(np.sum(mask)) < 2:
                raise ValueError(f"Insufficient valid paired samples for model '{mv}'.")
            c_sub = clim_arr[mask] if clim_arr is not None else None
            metrics_by_model[mv] = _weighted_stats(obs_arr[mask], marr[mask], weights_full[mask], c_sub)

        # Warn if pairwise sample counts differ when common_mask=False
        counts = {m["n_paired"] for m in metrics_by_model.values()}
        if len(counts) > 1:
            warnings.append("Models were scored on different valid sample counts because common_mask=False.")

        best_rmse_model = min(metrics_by_model, key=lambda k: metrics_by_model[k]["rmse"])
        summary = {
            "obs_var": obs_var,
            "units": units,
            "weight_mode": weight_mode,
            "common_mask": common_mask,
            "best_rmse_model": best_rmse_model,
            "models": metrics_by_model,
        }
    finally:
        ds.close()

    outputs: list[Path] = []
    artifacts: dict[str, str] = {}
    if any(m["pearson_r"] is None for m in metrics_by_model.values()):
        warnings.append("Zero variance makes correlation undefined. Taylor diagram omitted.")
    elif params.get("plot", True):
        from ..plotting.diagnostics import render_taylor_diagram

        fig_png, fig_pdf = render_taylor_diagram(metrics_by_model, run_dir)
        outputs.extend([fig_png, fig_pdf])
        artifacts = {"figure_png": str(fig_png.resolve()), "figure_pdf": str(fig_pdf.resolve())}

    manifest = write_manifest(
        run_dir,
        "evaluate",
        params,
        inputs=[path],
        outputs=outputs,
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "evaluate",
        "status": "ok",
        "summary": summary,
        "artifacts": artifacts,
        "warnings": warnings,
        "manifest": manifest,
    }
