"""Tests for publication plotting, Python/MATLAB codegen, paper reproduction, reports, and OceanGraph bridge."""

from __future__ import annotations

from datetime import date
import json
from pathlib import Path

from oceandsh.data.acquire import split_date_chunks
from oceandsh.engine import dispatch_action


def test_all_publication_figures(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    files = sample["summary"]["files"]

    # 1. Spatial SST map (default robust + explicit manual scale)
    m_fig = dispatch_action("plot", {"path": files["spatial_field"], "kind": "map", "variable": "sst"}, cwd=tmp_path)
    assert Path(m_fig["artifacts"]["figure_png"]).stat().st_size > 5000
    assert Path(m_fig["artifacts"]["figure_pdf"]).stat().st_size > 2000
    m_man = dispatch_action(
        "plot",
        {"path": files["spatial_field"], "kind": "map", "variable": "sst", "scale_mode": "manual", "vmin": 26.0, "vmax": 31.0},
        cwd=tmp_path,
    )
    assert m_man["summary"]["scale_mode"] == "manual"
    assert m_man["summary"]["color_limits"] == [26.0, 31.0]

    # 1b. Summary scope metadata
    sum_res = dispatch_action("summary", {"path": files["spatial_field"], "variable": "sst"}, cwd=tmp_path)
    assert sum_res["summary"]["dims"] == ["time", "lat", "lon"]
    assert len(sum_res["summary"]["shape"]) == 3
    assert "spatial_bounds" in sum_res["summary"]
    assert "time_range" in sum_res["summary"]

    # 1c. Catalog includes East China Sea & Zhoushan; quarterly chunker splits full year 2025
    cat = dispatch_action("catalog", {}, cwd=tmp_path)
    basin_ids = {b["id"] for b in cat["catalog"]["basins"]}
    assert {"east_china_sea", "zhoushan", "south_china_sea"}.issubset(basin_ids)
    chunks = split_date_chunks(date(2025, 1, 1), date(2025, 12, 31), max_days=90)
    assert len(chunks) == 5
    assert chunks[0][0] == date(2025, 1, 1) and chunks[-1][1] == date(2025, 12, 31)
    assert all((c_end - c_start).days < 90 for c_start, c_end in chunks)

    # 1d. Directory inspection discovers all NetCDF files in workspace & monthly_sst codegen validates
    dir_inv = dispatch_action("inspect", {"path": "."}, cwd=tmp_path)
    assert dir_inv["summary"]["mode"] == "directory"
    assert dir_inv["summary"]["count"] >= 4
    monthly_code = dispatch_action("code", {"task": "monthly_sst", "variable": "sst"}, cwd=tmp_path)
    assert monthly_code["code"]["audit"]["syntax_valid"] is True
    assert "open_netcdf_dataset" in monthly_code["code"]["python"]
    assert "groupby" in monthly_code["code"]["python"]

    # 2. Current vectors over zero-centered diverging SSH
    c_fig = dispatch_action("plot", {"path": files["spatial_field"], "kind": "currents", "u_var": "u", "v_var": "v", "bg_var": "ssh"}, cwd=tmp_path)
    assert Path(c_fig["artifacts"]["figure_png"]).stat().st_size > 5000
    om = c_fig["summary"]["overlay_meta"]
    assert om["variable"] == "ssh"
    assert om["cmap"] == "balance"
    assert abs(om["vmin"] + om["vmax"]) < 1e-6

    # 3. Argo 4-panel + T-S isopycnal diagram
    a_fig = dispatch_action("argo", {"path": files["argo_profile"], "plot": True}, cwd=tmp_path)
    assert Path(a_fig["artifacts"]["figure_png"]).stat().st_size > 5000
    assert Path(a_fig["artifacts"]["ts_figure_png"]).stat().st_size > 5000

    # 4. Hobday MHW timeline
    e_fig = dispatch_action("events", {"path": files["extremes_series"], "mode": "mhw", "variable": "sst", "plot": True}, cwd=tmp_path)
    assert Path(e_fig["artifacts"]["figure_png"]).stat().st_size > 5000
    assert "record_start" in e_fig["summary"] and "record_end" in e_fig["summary"]
    assert "plot_window_start" in e_fig["summary"] and "plot_window_event_count" in e_fig["summary"]

    # 4b. Diverging SST anomaly episodes (warm & cold Z-score departures)
    anom_fig = dispatch_action(
        "events",
        {"path": files["extremes_series"], "mode": "sst_anomaly", "variable": "sst", "threshold_sigma": 1.2, "plot": True},
        cwd=tmp_path,
    )
    assert anom_fig["summary"]["mode"] == "sst_anomaly"
    assert anom_fig["summary"]["warm_event_count"] >= 1
    assert Path(anom_fig["artifacts"]["figure_png"]).stat().st_size > 5000

    # 5. Polar Taylor diagram
    t_fig = dispatch_action(
        "evaluate",
        {"path": files["forecast_hindcast"], "obs_var": "obs_sst", "model_vars": ["model_xihe", "model_hycom"], "plot": True},
        cwd=tmp_path,
    )
    assert Path(t_fig["artifacts"]["figure_png"]).stat().st_size > 5000


def test_codegen_reproduction_and_report(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    files = sample["summary"]["files"]

    # Codegen Python + MATLAB + live run/debug execution
    code = dispatch_action("code", {"task": "argo_mld_ts", "path": files["argo_profile"]}, cwd=tmp_path)
    assert code["code"]["audit"]["syntax_valid"] is True
    assert "gsw.SA_from_SP" in code["code"]["python"]
    assert "gsw_SA_from_SP" in code["code"]["matlab"]

    run_ok = dispatch_action("run_code", {"code": code["code"]["python"], "task": "argo_mld_ts"}, cwd=tmp_path)
    assert run_ok["summary"]["passed"] is True
    assert "MLD:" in run_ok["execution"]["stdout"]

    run_err = dispatch_action("run_code", {"code": "import xarray as xr\nds = xr.open_dataset('missing.nc')\nprint(ds['bad_var'])", "task": "debug_test"}, cwd=tmp_path)
    assert run_err["summary"]["passed"] is False
    assert run_err["execution"]["diagnostics"]["error_type"] in {"FileNotFoundError", "KeyError"}
    assert len(run_err["execution"]["diagnostics"]["fix_hints"]) >= 1

    # Reproduction plan (with runnable script) + live execute + replay
    plan = dispatch_action("reproduce", {"mode": "plan", "paper": "SCS Argo MLD Benchmark", "dataset": files["argo_profile"], "metric": "mld_m"}, cwd=tmp_path)
    assert Path(plan["artifacts"]["experiment_script"]).is_file()
    assert "def " in plan["script_python"] or "xr.open_dataset" in plan["script_python"]

    argo_run = dispatch_action("argo", {"path": files["argo_profile"], "plot": True}, cwd=tmp_path)
    expected_mld = argo_run["summary"]["mld_m"]
    exec_res = dispatch_action(
        "reproduce",
        {
            "mode": "execute",
            "paper": "SCS Argo MLD Benchmark",
            "dataset": files["argo_profile"],
            "metric": "mld_m",
            "expected": expected_mld,
            "tolerance": 0.5,
        },
        cwd=tmp_path,
    )
    assert exec_res["summary"]["passed"] is True
    assert len(exec_res["steps"]) >= 4
    assert Path(exec_res["artifacts"]["experiment_script"]).is_file()
    replay_ok = dispatch_action(
        "reproduce",
        {
            "mode": "replay",
            "manifest_path": argo_run["manifest"]["manifest_path"],
            "metric": "mld_m",
            "expected": expected_mld,
            "tolerance": 0.01,
        },
        cwd=tmp_path,
    )
    assert replay_ok["summary"]["passed"] is True
    assert replay_ok["summary"]["input_hashes_verified"] is True

    # Report dossier with data + figures + code evidence
    rep = dispatch_action(
        "report",
        {
            "manifests": [argo_run["manifest"]["manifest_path"]],
            "title": "Test Dossier",
            "citations": [{"title": "SCS Warm Pool Study", "year": 2024, "source": "JGR Oceans"}],
        },
        cwd=tmp_path,
    )
    assert rep["summary"]["all_verified"] is True
    assert rep["summary"]["figure_count"] >= 1
    assert rep["summary"]["code_evidence_count"] >= 1
    assert Path(rep["artifacts"]["report_md"]).is_file()
    md_text = Path(rep["artifacts"]["report_md"]).read_text(encoding="utf-8")
    assert "Reproducible Code Evidence" in md_text
    assert "```python" in md_text
    html_text = Path(rep["artifacts"]["report_html"]).read_text(encoding="utf-8")
    assert "data:image/png;base64," in html_text
    assert "SCS Warm Pool Study" in html_text
    assert "Reproducible Code Evidence" in html_text

    # Structured scientific ordering & HTML tables (evaluate passed first, summary passed last)
    sum_run = dispatch_action("summary", {"path": files["spatial_field"], "variable": "sst"}, cwd=tmp_path)
    ev_run = dispatch_action("events", {"path": files["extremes_series"], "mode": "mhw", "variable": "sst", "plot": False}, cwd=tmp_path)
    eval_run = dispatch_action(
        "evaluate",
        {"path": files["forecast_hindcast"], "obs_var": "obs_sst", "model_vars": ["model_xihe", "model_hycom"], "plot": False},
        cwd=tmp_path,
    )
    rep2 = dispatch_action(
        "report",
        {"manifests": [eval_run["manifest"]["manifest_path"], ev_run["manifest"]["manifest_path"], sum_run["manifest"]["manifest_path"]], "title": "Structured Dossier"},
        cwd=tmp_path,
    )
    html2 = Path(rep2["artifacts"]["report_html"]).read_text(encoding="utf-8")
    assert html2.index("Summary — sst") < html2.index("Evaluate")
    assert "<h3>Model Comparison</h3>" in html2
    assert "<h3>Detected Events" in html2
    assert '{"n_paired"' not in html2
    assert "&quot;n_paired&quot;" not in html2.split("<details")[0]


def test_oceangraph_bridge_local_and_xihe(tmp_path: Path):
    status = dispatch_action("oceangraph", {"mode": "status"}, cwd=tmp_path)
    assert status["status"] == "ok"

    # Local evidence.json fixture
    ev_file = tmp_path / "evidence.json"
    ev_file.write_text(json.dumps([{"id": "p1", "title": "South China Sea Warm Pool Dynamics", "year": 2023}]), encoding="utf-8")
    ev = dispatch_action("oceangraph", {"mode": "search_papers", "query": "warm pool", "evidence_path": str(ev_file)}, cwd=tmp_path)
    assert ev["summary"]["count"] == 1
    assert ev["citations"][0]["title"] == "South China Sea Warm Pool Dynamics"

    # XiHe forecast inspection
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    xihe = dispatch_action("oceangraph", {"mode": "xihe_forecast_inspect", "path": sample["summary"]["files"]["spatial_field"]}, cwd=tmp_path)
    assert xihe["summary"]["has_sst"] is True
    assert xihe["summary"]["has_currents"] is True
    assert xihe["summary"]["xihe_compatible"] is None
    assert not xihe["summary"]["inference_verified"]
    assert xihe["summary"]["detected_fields"] == {"ssh": "ssh", "sst": "sst", "u": "u", "v": "v"}
