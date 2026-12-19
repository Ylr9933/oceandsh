"""Opt-in live public oceanographic data tests (set OCEANDSH_LIVE=1)."""

from __future__ import annotations

import os
from pathlib import Path
import pytest

from oceandsh.engine import dispatch_action


pytestmark = pytest.mark.skipif(
    os.environ.get("OCEANDSH_LIVE") != "1",
    reason="Set OCEANDSH_LIVE=1 to run live NOAA ERDDAP and Argo GDAC network tests.",
)


def test_live_noaa_oisst(tmp_path: Path):
    noaa = dispatch_action(
        "download",
        {
            "dataset": "noaa_oisst_v21",
            "variable": "sst",
            "bbox": [115.0, 10.0, 120.0, 16.0],
            "start": "2020-01-01",
            "end": "2020-01-02",
        },
        cwd=tmp_path,
    )
    assert noaa["status"] == "ok"
    noaa_insp = dispatch_action("inspect", {"path": noaa["artifacts"]["dataset_nc"]}, cwd=tmp_path)
    assert noaa_insp["metadata"]["grid_geometry"] == "rectilinear_1d"


def test_live_argo_gdac(tmp_path: Path):
    argo_dl = dispatch_action(
        "float",
        {"dac": "coriolis", "wmo": "6902746", "cycle": 1, "mode": "D"},
        cwd=tmp_path,
    )
    assert argo_dl["status"] == "ok"
    argo_res = dispatch_action("argo", {"path": argo_dl["artifacts"]["dataset_nc"], "plot": True}, cwd=tmp_path)
    assert argo_res["summary"]["valid_levels"] >= 90
    assert 10.0 <= argo_res["summary"]["mld_m"] <= 50.0
    assert Path(argo_res["artifacts"]["figure_png"]).is_file()
    assert Path(argo_res["artifacts"]["ts_figure_png"]).is_file()
