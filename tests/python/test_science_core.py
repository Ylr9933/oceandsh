"""Core ocean science tests: CF inspection, Unicode safety, QARTOD, TEOS-10, Hobday MHW, and forecast evaluation."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
import numpy as np
import xarray as xr

from oceandsh.core.provenance import sha256_file
from oceandsh.engine import dispatch_action


def test_sample_inspect_and_unicode_paths(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    assert sample["status"] == "ok"
    field_nc = Path(sample["summary"]["files"]["spatial_field"])
    assert field_nc.is_file()

    # Inspect original benchmark
    insp = dispatch_action("inspect", {"path": str(field_nc)}, cwd=tmp_path)
    assert insp["metadata"]["grid_geometry"] == "rectilinear_1d"
    assert insp["metadata"]["vertical_coordinate"]["kind"] == "z_depth"
    assert any(v["name"] == "sst" and v["missing_count"] >= 1 for v in insp["metadata"]["variables"])

    # Verify clockwise geostrophic balance around warm-core SSH high (Northern Hemisphere)
    ds_check = xr.open_dataset(field_nc)
    try:
        # North of eddy center (16.0N -> ~17.5N): eastward flow u > 0
        u_north = float(ds_check["u"].sel(lat=17.5, lon=114.8, method="nearest").isel(time=0).values)
        # East of eddy center (114.8E -> ~116.2E): southward flow v < 0
        v_east = float(ds_check["v"].sel(lat=16.0, lon=116.2, method="nearest").isel(time=0).values)
        assert u_north > 0.05 and v_east < -0.05
    finally:
        ds_check.close()

    # Copy into a directory with Unicode characters to verify Windows Unicode NetCDF safety
    uni_dir = tmp_path / "ocean_study_\u6d77\u6d0b"
    uni_dir.mkdir()
    uni_nc = uni_dir / "field_\u6d4b\u8bd5.nc"
    uni_nc.write_bytes(field_nc.read_bytes())

    uni_insp = dispatch_action("inspect", {"path": str(uni_nc)}, cwd=tmp_path)
    assert uni_insp["status"] == "ok"
    stat = dispatch_action("summary", {"path": str(uni_nc), "variable": "sst"}, cwd=tmp_path)
    assert stat["summary"]["weight_mode"] == "cos(lat)"
    assert stat["summary"]["missing_cells"] >= 1


def test_sigma_warning_and_curvilinear_rejection(tmp_path: Path):
    ds_sigma = xr.Dataset(
        {"temp": (["s_rho", "lat", "lon"], np.ones((3, 4, 5)) * 18.0, {"units": "degree_C"})},
        coords={
            "s_rho": ("s_rho", [-0.9, -0.5, -0.1], {"standard_name": "ocean_s_coordinate_g1"}),
            "lat": [10.0, 11.0, 12.0, 13.0],
            "lon": [110.0, 111.0, 112.0, 113.0, 114.0],
        },
    )
    sigma_path = tmp_path / "sigma.nc"
    ds_sigma.to_netcdf(sigma_path)
    res = dispatch_action("inspect", {"path": str(sigma_path)}, cwd=tmp_path)
    assert res["metadata"]["vertical_coordinate"]["kind"] == "sigma_terrain_following"
    assert any("sigma" in w.lower() for w in res["warnings"])

    # Curvilinear 2D grid rejection in subset
    lat2d = np.broadcast_to(np.linspace(10, 14, 4)[:, None], (4, 5))
    lon2d = np.broadcast_to(np.linspace(110, 114, 5)[None, :], (4, 5))
    ds_curv = xr.Dataset(
        {"sst": (["y", "x"], np.ones((4, 5)) * 26.0, {"units": "degree_C"})},
        coords={"lat": (["y", "x"], lat2d), "lon": (["y", "x"], lon2d)},
    )
    curv_path = tmp_path / "curvilinear.nc"
    ds_curv.to_netcdf(curv_path)
    try:
        dispatch_action("subset", {"path": str(curv_path), "bbox": [111, 11, 113, 13]}, cwd=tmp_path)
        assert False, "Expected curvilinear subset to raise ValueError"
    except ValueError as exc:
        assert "curvilinear" in str(exc).lower()


def test_qartod_qc_immutability_and_inversion(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    field_nc = Path(sample["summary"]["files"]["spatial_field"])
    before_hash = sha256_file(field_nc)

    qc = dispatch_action("quality", {"path": str(field_nc), "variable": "sst", "lower": -2.0, "upper": 40.0}, cwd=tmp_path)
    assert sha256_file(field_nc) == before_hash
    assert qc["summary"]["missing_count"] >= 1
    assert qc["summary"]["checks"]["gross_range"] == 1
    assert qc["summary"]["checks"]["spike"] == 1
    assert qc["summary"]["fail_count"] == 2
    assert qc["summary"]["pass_pct"] > 99.0
    qc_nc = Path(qc["artifacts"]["dataset_nc"])
    assert qc_nc.is_file()
    assert qc_nc.name.startswith("qc_sst_")
    # Verify QC output is classified as derived_qc, NEVER hindcast
    qc_hdr = dispatch_action("scan_headers", {"paths": [str(qc_nc)]}, cwd=tmp_path)["headers"][str(qc_nc)]
    assert qc_hdr["role"] == "derived_qc"
    assert qc_hdr["is_derived"] is True
    assert qc_hdr["kind"] != "hindcast"
    assert "data/ocean/benchmark" in str(field_nc).replace("\\", "/")

    # Verify 3D temp(z=0) == sst identically (C1) and realistic 400m cooling
    with xr.open_dataset(field_nc) as fds:
        diff_surface = np.abs(fds["temp"].isel(time=1, depth=0).values - fds["sst"].isel(time=1).values)
        assert float(np.nanmax(diff_surface)) < 1e-6
        deep_mean = float(np.nanmean(fds["temp"].isel(time=1, depth=-1).values))
        assert 8.5 <= deep_mean <= 12.5

    # Hydrostatic density inversion check (cold salty over warm fresh water -> N^2 < 0)
    p = np.array([10.0, 50.0, 100.0])
    t = np.array([10.0, 28.0, 29.0])
    s = np.array([36.0, 33.0, 33.0])
    inv_ds = xr.Dataset(
        {
            "PRES_ADJUSTED": (["N_LEVELS"], p),
            "TEMP_ADJUSTED": (["N_LEVELS"], t),
            "PSAL_ADJUSTED": (["N_LEVELS"], s),
        }
    )
    inv_path = tmp_path / "inversion.nc"
    inv_ds.to_netcdf(inv_path)
    qc_inv = dispatch_action("quality", {"path": str(inv_path), "variable": "TEMP_ADJUSTED"}, cwd=tmp_path)
    assert qc_inv["summary"]["checks"]["density_inversions"] >= 1


def test_argo_teos10_and_strict_adjusted_gate(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    argo_nc = Path(sample["summary"]["files"]["argo_profile"])
    res = dispatch_action("argo", {"path": str(argo_nc), "plot": False}, cwd=tmp_path)
    s = res["summary"]
    assert s["adjusted_used"] is True
    assert 20.0 <= s["mld_m"] <= 50.0
    assert s["ild_m"] >= s["mld_m"]
    assert s["ohc_0_300m_gj_m2"] > 0

    # Raw-only Argo must fail unless allow_raw=True
    raw_ds = xr.Dataset({"PRES": (["N_LEVELS"], [10.0, 20.0, 30.0, 50.0]), "TEMP": (["N_LEVELS"], [25.0, 25.0, 22.0, 18.0]), "PSAL": (["N_LEVELS"], [34.0, 34.0, 34.5, 35.0])})
    raw_ds["LATITUDE"] = 15.0
    raw_ds["LONGITUDE"] = 115.0
    raw_path = tmp_path / "raw_argo.nc"
    raw_ds.to_netcdf(raw_path)
    try:
        dispatch_action("argo", {"path": str(raw_path), "plot": False}, cwd=tmp_path)
        assert False, "Expected raw-only Argo without allow_raw=True to fail"
    except ValueError as exc:
        assert "allow_raw" in str(exc)

    ok_raw = dispatch_action("argo", {"path": str(raw_path), "allow_raw": True, "plot": False}, cwd=tmp_path)
    assert ok_raw["summary"]["adjusted_used"] is False
    assert ok_raw["summary"]["ohc_0_300m_gj_m2"] is None
    between = dispatch_action("argo", {"path": str(raw_path), "allow_raw": True, "plot": False,
                                       "ref_pressure_dbar": 26.0}, cwd=tmp_path)
    assert 26.0 < between["summary"]["mld_dbar"] < 30.0
    unresolved = dispatch_action("argo", {"path": str(raw_path), "allow_raw": True, "plot": False,
                                          "density_threshold": 100}, cwd=tmp_path)
    assert unresolved["summary"]["mld_lower_bound"]
    assert unresolved["summary"]["blt_m"] is None
    assert any("unadjusted" in w.lower() for w in ok_raw["warnings"])

    # Smooth synthetic Argo must pass QARTOD without spurious density inversions
    qc_argo = dispatch_action("quality", {"path": str(argo_nc), "variable": "TEMP_ADJUSTED"}, cwd=tmp_path)
    assert qc_argo["summary"]["checks"]["density_inversions"] == 0


def test_extremes_hobday_and_short_baseline_warning(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    mhw_nc = Path(sample["summary"]["files"]["extremes_series"])

    mhw = dispatch_action("events", {"path": str(mhw_nc), "mode": "mhw", "variable": "sst", "plot": False}, cwd=tmp_path)
    assert mhw["summary"]["baseline_years"] >= 30.0
    assert mhw["summary"]["event_count"] >= 1
    assert max(e["duration_days"] for e in mhw["summary"]["events"]) >= 10

    hyp = dispatch_action("events", {"path": str(mhw_nc), "mode": "hypoxia", "variable": "o2", "threshold": 2.0, "plot": False}, cwd=tmp_path)
    assert hyp["summary"]["event_count"] >= 1
    assert hyp["summary"]["min_observed"] < 2.0

    # Short 2-year baseline triggers explicit Hobday warning
    dates = np.array([np.datetime64((datetime(2022, 1, 1) + timedelta(days=i)).strftime("%Y-%m-%d")) for i in range(730)])
    short_ds = xr.Dataset({"sst": (["time"], 26.0 + np.sin(np.arange(730) * 2 * np.pi / 365))}, coords={"time": dates})
    short_ds.sst.attrs["units"] = "degree_C"
    short_path = tmp_path / "short_sst.nc"
    short_ds.to_netcdf(short_path)
    short_mhw = dispatch_action("events", {"path": str(short_path), "mode": "mhw", "variable": "sst", "plot": False}, cwd=tmp_path)
    assert any("30 years" in w for w in short_mhw["warnings"])


def test_forecast_evaluation_common_mask(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    eval_nc = Path(sample["summary"]["files"]["forecast_hindcast"])

    ev = dispatch_action(
        "evaluate",
        {
            "path": str(eval_nc),
            "obs_var": "obs_sst",
            "model_vars": ["model_xihe", "model_hycom"],
            "clim_var": "climatology_sst",
            "weight_var": "cell_area",
            "common_mask": True,
            "plot": False,
        },
        cwd=tmp_path,
    )
    assert ev["summary"]["best_rmse_model"] == "model_xihe"
    assert ev["summary"]["models"]["model_xihe"]["n_paired"] == ev["summary"]["models"]["model_hycom"]["n_paired"]
    assert ev["summary"]["models"]["model_xihe"]["pearson_r"] > 0.85


def test_argo_discovery_georeferenced_fallback(tmp_path: Path, monkeypatch):
    import oceandsh.data.acquire as acq

    monkeypatch.setattr(acq, "_fetch_bytes", lambda *a, **kw: (_ for _ in ()).throw(TimeoutError("offline")))
    res = dispatch_action("float_search", {"bbox": [105, 3, 122, 24], "limit": 6}, cwd=tmp_path)
    floats = res["floats"]
    assert floats[0]["wmo"] == "2900391"
    assert floats[0]["dac"] == "aoml"
    assert 3 <= floats[0]["lat"] <= 24 and 105 <= floats[0]["lon"] <= 122
    assert all(3 <= f["lat"] <= 24 and 105 <= f["lon"] <= 122 for f in floats)
    atl = dispatch_action("float_search", {"bbox": [-62, 19, -59, 21]}, cwd=tmp_path)["floats"]
    assert atl[0]["wmo"] == "6902746"


def test_scan_headers_and_clean_calendar(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    files = sample["summary"]["files"]

    # Create a real-time Argo file lacking *_ADJUSTED arrays
    rt_argo = tmp_path / "R5900001_001.nc"
    xr.Dataset(
        {
            "PRES": (["N_PROF", "N_LEVELS"], [[10.0, 50.0, 150.0]]),
            "TEMP": (["N_PROF", "N_LEVELS"], [[28.0, 24.0, 16.0]]),
            "PSAL": (["N_PROF", "N_LEVELS"], [[33.8, 34.2, 34.6]]),
        },
        coords={"LATITUDE": (["N_PROF"], [15.0]), "LONGITUDE": (["N_PROF"], [115.0])},
    ).to_netcdf(rt_argo)

    # Gridded file without calendar attribute should return calendar=None (never "None")
    no_cal = tmp_path / "baseline.nc"
    xr.Dataset(
        {"sst": (["lat", "lon"], np.full((4, 4), 25.0))},
        coords={"lat": np.linspace(10, 13, 4), "lon": np.linspace(110, 113, 4)},
    ).to_netcdf(no_cal)

    scanned = dispatch_action(
        "scan_headers",
        {
            "paths": [
                files["spatial_field"],
                files["argo_profile"],
                files["extremes_series"],
                files["forecast_hindcast"],
                str(rt_argo),
                str(no_cal),
            ],
        },
        cwd=tmp_path,
    )
    by_path = scanned["headers"]
    assert by_path[files["spatial_field"]]["kind"] == "grid_4d"
    assert by_path[files["argo_profile"]]["kind"] == "argo"
    assert by_path[files["argo_profile"]]["has_argo_adjusted"] is True
    assert by_path[files["extremes_series"]]["kind"] == "timeseries"
    assert by_path[files["forecast_hindcast"]]["kind"] == "hindcast"
    assert by_path[str(rt_argo)]["kind"] == "argo"
    assert by_path[str(rt_argo)]["has_argo_raw"] is True
    assert by_path[str(rt_argo)]["has_argo_adjusted"] is False

    ins = dispatch_action("inspect", {"path": str(no_cal)}, cwd=tmp_path)
    assert ins["metadata"]["calendar"] is None

