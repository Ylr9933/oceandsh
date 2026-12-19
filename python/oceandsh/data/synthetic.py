"""Physically consistent South China Sea benchmark suite for offline testing."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
import numpy as np
import xarray as xr

from ..core.provenance import create_data_dir, create_run_dir, write_manifest
from ..core.validation import save_netcdf_dataset
from ..plotting.coastlines import compute_land_mask


def generate_sample(params: dict[str, Any] | None = None, cwd: str | Path | None = None) -> dict[str, Any]:
    """Generate a physically consistent synthetic oceanography benchmark suite."""
    params = params or {}
    run_dir = create_run_dir(cwd=cwd)
    bench_dir = create_data_dir("benchmark", cwd=cwd)
    # Never overwrite a previous benchmark or a locally edited copy.
    if any(bench_dir.glob("scs_synthetic_*.nc")):
        bench_dir = bench_dir / run_dir.name
    rng = np.random.default_rng(42)

    # 1. South China Sea spatial, 3D thermal & geostrophic current field
    lon = np.linspace(106.0, 121.0, 61)
    lat = np.linspace(8.0, 23.0, 61)
    lon2, lat2 = np.meshgrid(lon, lat)
    times = np.array([np.datetime64("2024-05-01"), np.datetime64("2024-05-02"), np.datetime64("2024-05-03")])
    depths = np.array([0.0, 20.0, 50.0, 100.0, 200.0, 400.0])

    # Real Natural Earth 50m land mask (Hainan, Vietnam coast, Luzon, Taiwan, Pearl River shelf)
    land = compute_land_mask(lon2, lat2)

    # Anticyclonic warm-core eddy centered at (114.8E, 16.0N) + cyclonic eddy at (112.2E, 12.8N)
    anti = np.exp(-(((lon2 - 114.8) / 1.9) ** 2 + ((lat2 - 16.0) / 1.7) ** 2))
    cyc = -0.7 * np.exp(-(((lon2 - 112.2) / 1.5) ** 2 + ((lat2 - 12.8) / 1.4) ** 2))
    # Basin-scale dynamic topography dipole + Luzon Strait inflow gradient
    ssh_base = 0.24 * anti + 0.20 * cyc + 0.08 * np.tanh((lon2 - 116.5) / 3.0) * np.exp(-((lat2 - 19.5) / 3.5) ** 2)

    # Exact geostrophic balance on the beta-plane:
    # u_g = -(g / f) d(eta)/dy, v_g = +(g / f) d(eta)/dx  -> clockwise around warm-core SSH high!
    g_acc = 9.81
    omega = 7.2921e-5
    r_earth = 6.371e6
    f_cor = 2.0 * omega * np.sin(np.deg2rad(np.clip(lat2, 3.0, 80.0)))
    dx_m = np.deg2rad(lon[1] - lon[0]) * r_earth * np.cos(np.deg2rad(lat2))
    dy_m = np.deg2rad(lat[1] - lat[0]) * r_earth
    dssh_dy, dssh_dx = np.gradient(ssh_base)
    u_geo = np.clip(-(g_acc / f_cor) * (dssh_dy / dy_m), -1.6, 1.6)
    v_geo = np.clip((g_acc / f_cor) * (dssh_dx / dx_m), -1.6, 1.6)

    # Dynamically consistent SST and SSS fields
    sst_base = 29.4 - 0.16 * (lat2 - 10.0) + 1.35 * anti + 0.9 * cyc
    sss_base = 33.6 + 0.06 * (lat2 - 10.0) - 0.32 * anti + 0.22 * np.exp(-((lon2 - 119.0) / 2.2) ** 2)

    sst = np.stack([sst_base + 0.14 * k + rng.normal(0.0, 0.05, sst_base.shape) for k in range(3)], axis=0)
    sss = np.stack([sss_base - 0.02 * k + rng.normal(0.0, 0.02, sst_base.shape) for k in range(3)], axis=0)
    ssh = np.stack([ssh_base + 0.01 * np.sin(k) for k in range(3)], axis=0)
    u = np.stack([u_geo * (1.0 - 0.03 * k) for k in range(3)], axis=0)
    v = np.stack([v_geo * (1.0 - 0.03 * k) for k in range(3)], axis=0)

    # 3D temperature field [time, depth, lat, lon] anchored strictly at temp(z=0) == sst
    t_deep = 9.2
    temp_4d = np.empty((3, depths.size, lat.size, lon.size), dtype=float)
    for k in range(3):
        # Thermocline deepens inside warm anticyclonic eddy and shoals in cyclonic eddy
        z_tc = 65.0 + 30.0 * anti + 22.0 * cyc
        f0 = 0.5 * (1.0 - np.tanh((0.0 - z_tc) / 55.0)) * 0.92 + 0.08
        for zi, z_m in enumerate(depths):
            if z_m <= 0.0:
                frac = np.ones_like(z_tc)
            else:
                raw_f = 0.5 * (1.0 - np.tanh((z_m - z_tc) / 55.0)) * 0.92 + 0.08 * np.exp(-z_m / 260.0)
                frac = np.clip(raw_f / np.maximum(f0, 1e-6), 0.0, 1.0)
            fld = t_deep + (sst[k] - t_deep) * frac
            fld[land] = np.nan
            temp_4d[k, zi] = fld

    for arr in (sst, sss, ssh, u, v):
        arr[:, land] = np.nan

    # Deliberate QARTOD QC defects on ocean pixels on day 0
    ocean_pts = np.argwhere(~land)
    p1 = ocean_pts[len(ocean_pts) // 4]
    p2 = ocean_pts[len(ocean_pts) // 2]
    p3 = ocean_pts[(3 * len(ocean_pts)) // 4]
    sst[0, p1[0], p1[1]] = np.nan   # missing value
    sst[0, p2[0], p2[1]] = 46.5     # gross range outlier
    sst[0, p3[0], p3[1]] += 6.4     # spatial spike

    field_ds = xr.Dataset(
        {
            "sst": (["time", "lat", "lon"], sst, {"standard_name": "sea_surface_temperature", "units": "degree_C", "long_name": "Sea Surface Temperature (Synthetic SCS)"}),
            "sss": (["time", "lat", "lon"], sss, {"standard_name": "sea_water_practical_salinity", "units": "PSU", "long_name": "Sea Surface Salinity (Synthetic SCS)"}),
            "ssh": (["time", "lat", "lon"], ssh, {"standard_name": "sea_surface_height_above_geoid", "units": "m", "long_name": "Sea Surface Height (Geostrophic)"}),
            "u": (["time", "lat", "lon"], u, {"standard_name": "eastward_sea_water_velocity", "units": "m s-1", "long_name": "Eastward Geostrophic Velocity"}),
            "v": (["time", "lat", "lon"], v, {"standard_name": "northward_sea_water_velocity", "units": "m s-1", "long_name": "Northward Geostrophic Velocity"}),
            "temp": (["time", "depth", "lat", "lon"], temp_4d, {"standard_name": "sea_water_potential_temperature", "units": "degree_C", "long_name": "Subsurface Water Temperature"}),
        },
        coords={
            "time": times,
            "depth": ("depth", depths, {"standard_name": "depth", "units": "m", "positive": "down", "axis": "Z"}),
            "lat": ("lat", lat, {"standard_name": "latitude", "units": "degrees_north"}),
            "lon": ("lon", lon, {"standard_name": "longitude", "units": "degrees_east"}),
        },
        attrs={
            "title": "SYNTHETIC South China Sea Geostrophic & 3D Thermal Field (NOT real observations)",
            "Conventions": "CF-1.10",
            "institution": "OceanDSH Benchmark Suite",
        },
    )
    field_path = save_netcdf_dataset(field_ds, bench_dir / "scs_synthetic_field.nc")

    # 2. Smooth C-infinity South China Sea Argo profile (NPTW subsurface salinity max + NPIW min, strictly N^2 > 0)
    pres = np.array([
        5.0, 10.0, 15.0, 20.0, 25.0, 30.0, 35.0, 40.0, 50.0, 60.0, 75.0, 90.0, 110.0, 130.0,
        150.0, 175.0, 200.0, 250.0, 300.0, 350.0, 400.0, 500.0, 600.0, 750.0, 900.0, 1000.0,
    ])
    # Smooth uniform mixed layer (~35 dbar) transitioning into smooth exponential thermocline without discontinuities
    tc_blend = 0.5 * (1.0 + np.tanh((pres - 54.0) / 8.0))
    temp = 28.65 - 0.0025 * np.minimum(pres, 45.0) - tc_blend * (24.4 * (1.0 - np.exp(-np.maximum(0.0, pres - 24.0) / 210.0)))
    # Smooth SCS water masses: fresh monsoon surface (33.55), NPTW salinity max (~160 dbar, 34.62), NPIW min (~500 dbar, 34.42), deep (34.54)
    halo = 0.5 * (1.0 + np.tanh((pres - 44.0) / 7.5))
    nptw = 0.36 * np.exp(-((pres - 165.0) / 70.0) ** 2)
    npiw = -0.14 * np.exp(-((pres - 480.0) / 170.0) ** 2)
    psal = 33.55 + 0.85 * halo + 0.16 * (1.0 - np.exp(-pres / 600.0)) + nptw + npiw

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
            "LATITUDE": (["N_PROF"], np.array([15.8]), {"units": "degrees_north"}),
            "LONGITUDE": (["N_PROF"], np.array([115.2]), {"units": "degrees_east"}),
        },
        attrs={"title": "SYNTHETIC South China Sea Argo Profile (NOT real observations)", "Conventions": "Argo-3.1"},
    )
    argo_path = save_netcdf_dataset(argo_ds, bench_dir / "scs_synthetic_argo.nc")

    # 3. Synthetic 32-year daily SST + DO series with AR(1) red-noise weather persistence & realistic asymmetric MHW
    n_days = 365 * 32
    base_dt = datetime(1993, 1, 1)
    t_days = np.array([np.datetime64((base_dt + timedelta(days=i)).strftime("%Y-%m-%d")) for i in range(n_days)])
    doy = np.arange(n_days) % 365
    yrs = np.arange(n_days) / 365.0
    seasonal = 27.1 + 2.15 * np.sin(2.0 * np.pi * (doy - 95) / 365.0) + 0.35 * np.cos(4.0 * np.pi * (doy - 95) / 365.0)
    enso_warming = 0.021 * yrs + 0.38 * np.sin(2.0 * np.pi * yrs / 3.7)

    # Synoptic AR(1) red noise (tau ~ 7 days)
    red = np.zeros(n_days, dtype=float)
    eps = rng.normal(0.0, 0.19, n_days)
    for i in range(1, n_days):
        red[i] = 0.86 * red[i - 1] + eps[i]

    # Asymmetric skewed-Gaussian Category III MHW peaking summer 2024 (~18 days active exceedance)
    mhw_center = 365 * 31 + 175
    dt_mhw = np.arange(n_days) - mhw_center
    sigma_mhw = np.where(dt_mhw < 0, 5.5, 9.5)
    mhw_pulse = 2.65 * np.exp(-0.5 * (dt_mhw / sigma_mhw) ** 2)
    sst_ts = seasonal + enso_warming + red + mhw_pulse

    do_red = np.zeros(n_days, dtype=float)
    do_eps = rng.normal(0.0, 0.08, n_days)
    for i in range(1, n_days):
        do_red[i] = 0.82 * do_red[i - 1] + do_eps[i]
    hypoxia_dip = -3.7 * np.exp(-0.5 * ((dt_mhw - 3.0) / 5.2) ** 2)
    do_ts = np.clip(5.45 - 0.55 * np.sin(2.0 * np.pi * (doy - 95) / 365.0) + do_red + hypoxia_dip, 0.35, 8.0)

    mhw_ds = xr.Dataset(
        {
            "sst": (["time"], sst_ts, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "o2": (["time"], do_ts, {"standard_name": "mass_concentration_of_oxygen_in_sea_water", "units": "mg L-1"}),
        },
        coords={"time": t_days},
        attrs={"title": "SYNTHETIC 32-year Daily SST & Oxygen Series (NOT real observations)", "Conventions": "CF-1.10"},
    )
    mhw_path = save_netcdf_dataset(mhw_ds, bench_dir / "scs_synthetic_mhw.nc")

    # 4. Synthetic multi-model forecast hindcast aligned grid with realistic spatial correlation structure
    area = np.cos(np.deg2rad(lat2)) * (111.0 * 0.25) ** 2
    obs = sst_base.copy()
    xihe = obs + 0.05 + 0.16 * np.sin(lon2 * 0.6) * np.cos(lat2 * 0.5) + rng.normal(0.0, 0.09, obs.shape)
    wenhai = obs - 0.04 + 0.14 * np.cos(lon2 * 0.55) * np.sin(lat2 * 0.55) + rng.normal(0.0, 0.08, obs.shape)
    hycom = obs - 0.26 + 0.32 * np.cos(lon2 * 0.45 + 0.8) + rng.normal(0.0, 0.18, obs.shape)
    clim = np.full_like(obs, float(np.nanmean(obs)))
    for arr in (obs, xihe, wenhai, hycom, clim):
        arr[land] = np.nan

    eval_ds = xr.Dataset(
        {
            "obs_sst": (["lat", "lon"], obs, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
            "model_wenhai": (["lat", "lon"], wenhai, {"standard_name": "sea_surface_temperature", "units": "degree_C"}),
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
    eval_path = save_netcdf_dataset(eval_ds, bench_dir / "scs_synthetic_hindcast.nc")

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
        source_meta={"origin": "benchmark", "provider": "OceanDSH Synthetic Benchmark"},
    )
    return {
        "action": "sample",
        "status": "ok",
        "summary": summary,
        "artifacts": summary["files"],
        "warnings": warnings,
        "manifest": manifest,
    }
