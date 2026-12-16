"""Synthetic oceanography benchmark suite for offline onboarding and verification."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
import numpy as np
import xarray as xr

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import save_netcdf_dataset


def generate_sample(params: dict[str, Any] | None = None, cwd: str | Path | None = None) -> dict[str, Any]:
    """Generate a clearly labeled synthetic ocean reference suite (field, Argo, MHW, hindcast)."""
    params = params or {}
    run_dir = create_run_dir(cwd=cwd)
    rng = np.random.default_rng(42)

    # 1. Synthetic South China Sea spatial & current field with deliberate QC defects
    lon = np.linspace(108.0, 120.0, 49)
    lat = np.linspace(8.0, 22.0, 57)
    lon2, lat2 = np.meshgrid(lon, lat)
    times = np.array([np.datetime64("2024-05-01"), np.datetime64("2024-05-02"), np.datetime64("2024-05-03")])

    eddy = np.exp(-((lon2 - 114.5) ** 2 / 3.2 + (lat2 - 15.0) ** 2 / 2.8))
    sst_base = 29.8 - 0.14 * (lat2 - 8.0) + 1.2 * eddy
    sst = np.stack([sst_base + 0.15 * k + rng.normal(0.0, 0.06, sst_base.shape) for k in range(3)], axis=0)
    # Land mask around Luzon / Hainan corners
    land = (lon2 > 118.8) & (lat2 > 18.0)
    sst[:, land] = np.nan
    # Deliberate QC defects on day 0
    sst[0, 12, 18] = np.nan  # missing value
    sst[0, 28, 24] = 46.5    # gross range outlier
    sst[0, 35, 30] = sst[0, 35, 30] + 6.8  # spatial spike

    sss = np.stack([33.7 + 0.04 * (lat2 - 8.0) - 0.35 * eddy for _ in range(3)], axis=0)
    sss[:, land] = np.nan

    ssh = np.stack([0.22 * eddy + 0.04 * np.sin((lat2 - 10.0) * 0.2) for _ in range(3)], axis=0)
    ssh[:, land] = np.nan

    # Geostrophic-like anticyclonic eddy circulation
    u = np.stack([-0.45 * (lat2 - 15.0) * eddy + 0.12 for _ in range(3)], axis=0)
    v = np.stack([0.45 * (lon2 - 114.5) * eddy for _ in range(3)], axis=0)
    u[:, land] = np.nan
    v[:, land] = np.nan

    field_ds = xr.Dataset(
        {
            "sst": (["time", "lat", "lon"], sst, {"standard_name": "sea_surface_temperature", "units": "degree_C", "long_name": "Synthetic Sea Surface Temperature"}),
            "sss": (["time", "lat", "lon"], sss, {"standard_name": "sea_water_practical_salinity", "units": "PSU", "long_name": "Synthetic Sea Surface Salinity"}),
            "ssh": (["time", "lat", "lon"], ssh, {"standard_name": "sea_surface_height_above_geoid", "units": "m", "long_name": "Synthetic Sea Surface Height"}),
            "u": (["time", "lat", "lon"], u, {"standard_name": "eastward_sea_water_velocity", "units": "m s-1", "long_name": "Synthetic Eastward Current"}),
            "v": (["time", "lat", "lon"], v, {"standard_name": "northward_sea_water_velocity", "units": "m s-1", "long_name": "Synthetic Northward Current"}),
        },
        coords={
            "time": times,
            "lat": ("lat", lat, {"standard_name": "latitude", "units": "degrees_north"}),
            "lon": ("lon", lon, {"standard_name": "longitude", "units": "degrees_east"}),
        },
        attrs={
            "title": "SYNTHETIC South China Sea Reference Field (NOT real observations)",
            "Conventions": "CF-1.10",
            "institution": "OceanDSH Benchmark Suite",
        },
    )
    field_path = save_netcdf_dataset(field_ds, run_dir / "scs_synthetic_field.nc")

    # 2. Synthetic Argo core profile with analytical MLD (~35 dbar) & barrier layer
    pres = np.arange(5.0, 1005.0, 10.0)
    temp = np.where(pres <= 45.0, 28.4 - 0.002 * pres, 28.4 * np.exp(-(pres - 45.0) / 260.0) + 3.2)
    psal = np.where(pres <= 32.0, 33.4, np.where(pres <= 180.0, 33.4 + 0.011 * (pres - 32.0), 35.0 - 0.0002 * (pres - 180.0)))
    n_lvl = len(pres)
    qc_good = np.array(["1"] * n_lvl, dtype="U1")
    argo_ds = xr.Dataset(
        {
            "PRES_ADJUSTED": (["N_PROF", "N_LEVELS"], pres[None, :], {"standard_name": "sea_water_pressure", "units": "dbar"}),
            "TEMP_ADJUSTED": (["N_PROF", "N_LEVELS"], temp[None, :], {"standard_name": "sea_water_temperature", "units": "degree_C"}),
            "PSAL_ADJUSTED": (["N_PROF", "N_LEVELS"], psal[None, :], {"standard_name": "sea_water_practical_salinity", "units": "PSU"}),
            "PRES_ADJUSTED_QC": (["N_PROF", "N_LEVELS"], qc_good[None, :]),
            "TEMP_ADJUSTED_QC": (["N_PROF", "N_LEVELS"], qc_good[None, :]),
            "PSAL_ADJUSTED_QC": (["N_PROF", "N_LEVELS"], qc_good[None, :]),
            "LATITUDE": (["N_PROF"], np.array([14.5]), {"units": "degrees_north"}),
            "LONGITUDE": (["N_PROF"], np.array([115.0]), {"units": "degrees_east"}),
        },
        attrs={"title": "SYNTHETIC Argo Profile (NOT real observations)", "Conventions": "Argo-3.1"},
    )
    argo_path = save_netcdf_dataset(argo_ds, run_dir / "scs_synthetic_argo.nc")

    # 3. Synthetic 32-year daily SST + DO time series with injected Category II MHW & hypoxia
    n_days = 365 * 32
    base_dt = datetime(1993, 1, 1)
    t_days = np.array([np.datetime64((base_dt + timedelta(days=i)).strftime("%Y-%m-%d")) for i in range(n_days)])
    doy = np.arange(n_days) % 365
    seasonal = 27.2 + 2.1 * np.sin(2.0 * np.pi * (doy - 95) / 365.0)
    sst_ts = seasonal + rng.normal(0.0, 0.32, n_days)
    # Inject 16-day marine heatwave in summer of year 31
    mhw_start = 365 * 31 + 170
    sst_ts[mhw_start:mhw_start + 16] += 2.6

    do_ts = 5.4 - 0.5 * np.sin(2.0 * np.pi * (doy - 95) / 365.0) + rng.normal(0.0, 0.15, n_days)
    do_ts[mhw_start + 2:mhw_start + 12] = 1.25  # Hypoxia episode (< 2.0 mg/L)

    mhw_ds = xr.Dataset(
        {
            "sst": (["time"], sst_ts, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "o2": (["time"], do_ts, {"standard_name": "mass_concentration_of_oxygen_in_sea_water", "units": "mg L-1"}),
        },
        coords={"time": t_days},
        attrs={"title": "SYNTHETIC 32-year Daily SST & Oxygen Series (NOT real observations)", "Conventions": "CF-1.10"},
    )
    mhw_path = save_netcdf_dataset(mhw_ds, run_dir / "scs_synthetic_mhw.nc")

    # 4. Synthetic multi-model forecast hindcast aligned grid
    area = np.cos(np.deg2rad(lat2)) * (111.0 * 0.25) ** 2
    obs = sst_base.copy()
    xihe = obs + rng.normal(0.04, 0.22, obs.shape)
    hycom = obs + rng.normal(-0.28, 0.45, obs.shape)
    clim = np.full_like(obs, float(np.nanmean(obs)))
    for arr in (obs, xihe, hycom, clim):
        arr[land] = np.nan

    eval_ds = xr.Dataset(
        {
            "obs_sst": (["lat", "lon"], obs, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "model_xihe": (["lat", "lon"], xihe, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "model_hycom": (["lat", "lon"], hycom, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "climatology_sst": (["lat", "lon"], clim, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "cell_area": (["lat", "lon"], area, {"units": "km2"}),
        },
        coords={
            "lat": ("lat", lat, {"standard_name": "latitude", "units": "degrees_north"}),
            "lon": ("lon", lon, {"standard_name": "longitude", "units": "degrees_east"}),
        },
        attrs={"title": "SYNTHETIC Multi-Model Hindcast Comparison (NOT real observations)", "Conventions": "CF-1.10"},
    )
    eval_path = save_netcdf_dataset(eval_ds, run_dir / "scs_synthetic_hindcast.nc")

    warnings = ["All generated datasets are synthetic benchmark fields for onboarding and algorithm checks; never report them as real observations."]
    summary = {
        "primary_path": str(field_path.resolve()),
        "files": {
            "spatial_field": str(field_path.resolve()),
            "argo_profile": str(argo_path.resolve()),
            "extremes_series": str(mhw_path.resolve()),
            "forecast_hindcast": str(eval_path.resolve()),
        },
    }
    manifest = write_manifest(
        run_dir,
        "sample",
        params,
        outputs=[field_path, argo_path, mhw_path, eval_path],
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "sample",
        "status": "ok",
        "summary": summary,
        "artifacts": {
            "dataset_nc": str(field_path.resolve()),
            **summary["files"],
        },
        "warnings": warnings,
        "manifest": manifest,
    }
