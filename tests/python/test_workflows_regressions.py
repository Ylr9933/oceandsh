"""Scientific and data integrity regressions for the Studio workflows."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import xarray as xr

from oceandsh.data import acquire
from oceandsh.engine import dispatch_action
from oceandsh.science.extremes import _extract_contiguous_runs, _hobday_climatology
from oceandsh.workflows.codegen import _diagnose_execution_failure, run_and_debug_code


def field(tmp_path):
    ds = xr.Dataset(
        {"sst": (("time", "lat", "lon"), np.arange(12.0).reshape(3, 2, 2), {"units": "degree_C"})},
        coords={"time": pd.date_range("2024-02-28", periods=3), "lat": [12, 13], "lon": [112, 113]},
    )
    path = tmp_path / "field.nc"
    ds.to_netcdf(path)
    return ds, path


def test_inspection_preview_has_no_evidence_side_effects(tmp_path):
    _, path = field(tmp_path)
    result = dispatch_action("inspect", {"path": str(path), "preview": True}, cwd=tmp_path)
    assert "manifest" not in result
    assert result["metadata"]["dimensions"]["time"] == 3
    assert not list(tmp_path.rglob("manifest.json"))


def test_persistence_only_uses_initial_state(tmp_path):
    ds, path = field(tmp_path)
    args = dict(path=str(path), variable="sst", time_index=0, lead_days=2)
    r = dispatch_action("forecast", args, cwd=tmp_path)
    with xr.open_dataset(r["artifacts"]["dataset_nc"]) as predicted:
        np.testing.assert_array_equal(predicted.time.values, ds.time.values[1:])
        assert predicted.forecast_reference_time.values == ds.time.values[0]
        for i in range(2):
            np.testing.assert_array_equal(predicted.sst.values[i], ds.sst.values[0])
    for change in [dict(lead_days=0), dict(lead_days=31), dict(time_index=-1), dict(time_index=3)]:
        with pytest.raises(ValueError):
            dispatch_action("forecast", {**args, **change}, cwd=tmp_path)


def test_verify_paired_cells_after_transpose_and_broadcast(tmp_path):
    ds, _ = field(tmp_path)
    ds["model"] = ds.sst.transpose("lat", "lon", "time")
    ds["second"] = ds.sst.copy(deep=True)
    ds.second.values[0, 0, 0] = np.nan
    ds["clim"] = ds.sst.isel(time=0, drop=True)
    ds["area"] = (("lat", "lon"), [[1, 0], [2, 3]])
    path = tmp_path / "comparison.nc"
    ds.to_netcdf(path)
    args = dict(path=str(path), obs_var="sst", model_vars=["model", "second"], clim_var="clim",
                weight_var="area", plot=False, common_mask=True)
    scores = dispatch_action("evaluate", args, cwd=tmp_path)["summary"]["models"]
    for row in scores.values():
        assert row["n_paired"] == 8
        assert row["rmse"] == 0.0
        assert row["acc"] == 1.0
    ds.model.attrs["units"] = "K"
    ds.to_netcdf(path)
    with pytest.raises(ValueError, match="Unit mismatch"):
        dispatch_action("evaluate", args, cwd=tmp_path)


def test_climatology_and_event_merging():
    days = pd.date_range("2019-01-01", "2020-12-31")
    means, _, _, _ = _hobday_climatology(days, days.month.to_numpy(), None, None, 90)
    series = pd.Series(means, index=days)
    assert series["2019-03-01"] == series["2020-03-01"]
    assert series["2020-02-29"] == (series["2020-02-28"] + series["2020-03-01"]) / 2
    mask = np.array([True] * 4 + [False] + [True] * 4)
    assert _extract_contiguous_runs(mask, 5, 2) == []
    assert _extract_contiguous_runs(mask, 4, 0) == [(0, 3), (5, 8)]
    assert _extract_contiguous_runs(mask, 4, 1) == [(0, 8)]


def test_zero_threshold_direction_and_missing_day(tmp_path):
    ds = xr.Dataset({"series": ("time", [-1, -2, -1, 0, 1])}, coords={"time": pd.date_range("2025-01-01", periods=5)})
    path = tmp_path / "daily.nc"
    ds.to_netcdf(path)
    args = dict(path=str(path), variable="series", mode="threshold", threshold=0, direction="below",
                max_gap=0, min_duration=3, plot=False)
    result = dispatch_action("events", args, cwd=tmp_path)["summary"]
    assert result["max_duration_days"] == 3
    assert result["events"][0]["peak_value"] == -2
    with pytest.raises(ValueError, match="mg/L"):
        dispatch_action("events", dict(args, mode="hypoxia"), cwd=tmp_path)
    ds.isel(time=[0, 1, 3, 4]).to_netcdf(path)
    with pytest.raises(ValueError, match="consecutive"):
        dispatch_action("events", args, cwd=tmp_path)


def test_downloads_do_not_overwrite_other_regions_or_valid_files(monkeypatch, tmp_path):
    _, path = field(tmp_path)
    args = dict(bbox=[112, 12, 113, 13], start="2024-02-28", end="2024-03-10")
    monkeypatch.setattr(acquire, "_fetch_bytes", lambda *a, **kw: path.read_bytes())
    first = Path(acquire.download_erddap(args, cwd=tmp_path)["artifacts"]["dataset_nc"])
    other = acquire.download_erddap(dict(args, bbox=[116, 10, 118, 11]), cwd=tmp_path)
    assert first != Path(other["artifacts"]["dataset_nc"])
    monkeypatch.setattr(acquire, "_fetch_bytes", lambda *a, **kw: b"invalid data")
    with pytest.raises(RuntimeError, match="unavailable"):
        acquire.download_erddap(args, cwd=tmp_path)
    assert first.read_bytes() == path.read_bytes()
    assert not list(first.parent.glob(".partial-*"))


def test_run_code_diagnostics_for_cartopy_and_unicode_netcdf(tmp_path):
    cart_diag = _diagnose_execution_failure("ModuleNotFoundError: No module named 'cartopy'", timed_out=False)
    assert any("draw_land_mask" in h for h in cart_diag["fix_hints"])

    uni_err = "FileNotFoundError: [Errno 2] No such file or directory: 'E:\\\\ws\\\\\\u6d77\\u6d0b\\\\data.nc'"
    uni_diag = _diagnose_execution_failure(uni_err, timed_out=False)
    assert any("h5netcdf" in h and "open_netcdf_dataset" in h for h in uni_diag["fix_hints"])

    _, src = field(tmp_path)
    uni_dir = tmp_path / "ocean_\u6d77\u6d0b"
    uni_dir.mkdir()
    uni_nc = uni_dir / "field_\u6d4b\u8bd5.nc"
    uni_nc.write_bytes(src.read_bytes())
    res = run_and_debug_code(
        {
            "code": (
                "from oceandsh.core.validation import open_netcdf_dataset\n"
                f"ds = open_netcdf_dataset(r'{uni_nc}')\n"
                "print('vars=' + ','.join(ds.data_vars))\n"
            )
        },
        cwd=tmp_path,
    )
    assert res["summary"]["passed"] is True
    assert "vars=sst" in res["execution"]["stdout"]
