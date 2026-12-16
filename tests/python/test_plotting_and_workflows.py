"""Tests for publication plotting, Python/MATLAB codegen, paper reproduction, reports, and OceanGraph bridge."""

from __future__ import annotations

import json
from pathlib import Path

from oceandsh.engine import dispatch_action


def test_all_publication_figures(tmp_path: Path):
    sample = dispatch_action("sample", {}, cwd=tmp_path)
    files = sample["summary"]["files"]

    # 1. Spatial SST map
    m_fig = dispatch_action("plot", {"path": files["spatial_field"], "kind": "map", "variable": "sst"}, cwd=tmp_path)
    assert Path(m_fig["artifacts"]["figure_png"]).stat().st_size > 5000
    assert Path(m_fig["artifacts"]["figure_pdf"]).stat().st_size > 2000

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

    # Codegen Python + MATLAB
    code = dispatch_action("code", {"task": "argo_mld_ts", "path": files["argo_profile"]}, cwd=tmp_path)
    assert code["code"]["audit"]["syntax_valid"] is True
    assert "gsw.SA_from_SP" in code["code"]["python"]
    assert "gsw_SA_from_SP" in code["code"]["matlab"]

    # Reproduction plan + replay
    plan = dispatch_action("reproduce", {"mode": "plan", "paper": "SCS Argo MLD Benchmark", "metric": "mld_m"}, cwd=tmp_path)
    assert plan["summary"]["open_question_count"] >= 1

    argo_run = dispatch_action("argo", {"path": files["argo_profile"], "plot": True}, cwd=tmp_path)
    expected_mld = argo_run["summary"]["mld_m"]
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

    # Report dossier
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
    assert Path(rep["artifacts"]["report_md"]).is_file()
    html_text = Path(rep["artifacts"]["report_html"]).read_text(encoding="utf-8")
    assert "data:image/png;base64," in html_text
    assert "SCS Warm Pool Study" in html_text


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
    assert xihe["summary"]["xihe_compatible"] is True
    assert xihe["summary"]["detected_fields"] == {"ssh": "ssh", "sst": "sst", "u": "u", "v": "v"}
