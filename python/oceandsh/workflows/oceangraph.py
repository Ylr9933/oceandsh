"""Bridge to OceanGraph CLI, evidence ledgers, and XiHe forecast NetCDF inspection."""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
from typing import Any

from ..core.provenance import create_run_dir, sha256_file, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path, resolve_oceangraph_env
from ..data.inspect import LAT_ALIASES, LON_ALIASES, find_coord_name


def _locate_oceangraph_cli() -> list[str] | None:
    exe = shutil.which("oceangraph")
    if exe:
        return [exe]
    try:
        import oceangraph  # noqa: F401
        import sys

        return [sys.executable, "-m", "oceangraph.cli"]
    except ImportError:
        return None


def oceangraph_bridge(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Check OceanGraph readiness, execute paper/news search, or inspect XiHe forecasts."""
    mode = str(params.get("mode") or "status").strip().lower()
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    if mode == "status":
        cli = _locate_oceangraph_cli()
        base_url = os.environ.get("OCEANGRAPH_API_BASE_URL", "")
        has_key = bool(os.environ.get("OCEANGRAPH_API_KEY", "").strip())
        summary = {
            "mode": "status",
            "cli_available": cli is not None,
            "api_base_url": base_url or None,
            "api_key_configured": has_key,
            "supported_workflows": [
                "search_papers",
                "search_events",
                "search_evidence",
                "idea_grounding",
                "idea_generate",
                "claim_check",
                "xihe_forecast_inspect",
            ],
        }
        if not cli:
            warnings.append("OceanGraph CLI is not installed in the active Python environment. Install from OceanGraph/oceangraph to enable live retrieval.")
        elif not has_key:
            warnings.append("OCEANGRAPH_API_KEY is not set in environment; online paper/news retrieval requires a token from oceangraph.zjukg.cn.")
        manifest = write_manifest(run_dir, "oceangraph", params, summary=summary, warnings=warnings)
        return {
            "action": "oceangraph",
            "status": "ok",
            "summary": summary,
            "warnings": warnings,
            "manifest": manifest,
        }

    if mode in {"xihe_forecast_inspect", "forecast_inspect"}:
        path = resolve_input_path(params["path"], cwd=cwd)
        ds = open_netcdf_dataset(path)
        try:
            lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
            lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
            vars_list = list(ds.data_vars)
            ssh_var = next((v for v in vars_list if v.lower() in {"ssh", "zos", "adt", "sla"}), None)
            sst_var = next((v for v in vars_list if "sst" in v.lower() or "thetao" in v.lower() or v.lower() == "temp"), None)
            u_var = next((v for v in vars_list if v.lower() in {"u", "uo", "u_vel", "ugos"}), None)
            v_var = next((v for v in vars_list if v.lower() in {"v", "vo", "v_vel", "vgos"}), None)
            temp_3d_var = next((v for v in vars_list if v.lower() in {"temp", "thetao", "t", "temperature"} and ds[v].ndim >= 3), None)
            sal_3d_var = next((v for v in vars_list if v.lower() in {"sal", "so", "sss", "psal", "salinity"} and ds[v].ndim >= 3), None)
            detected_fields = {"ssh": ssh_var, "sst": sst_var, "u": u_var, "v": v_var}
            detected_3d_fields = {"temp_3d": temp_3d_var, "sal_3d": sal_3d_var}
            warnings.append("Field inventory only. Global grid, forcing and checkpoint compatibility have not been tested.")
            summary = {
                "mode": mode,
                "file": path.name,
                "variables": vars_list,
                "dimensions": {k: int(v) for k, v in ds.sizes.items()},
                "detected_fields": detected_fields,
                "detected_3d_fields": detected_3d_fields,
                "xihe_compatible": None,
                "wenhai_compatible": None,
                "inference_verified": False,
                "has_currents": bool(u_var and v_var),
                "has_sst": bool(sst_var),
                "has_ssh": bool(ssh_var),
                "has_3d_state": bool(temp_3d_var and sal_3d_var),
                "lat_name": lat_name,
                "lon_name": lon_name,
            }
        finally:
            ds.close()
        manifest = write_manifest(run_dir, "oceangraph", params, inputs=[path], summary=summary, warnings=warnings)
        return {
            "action": "oceangraph",
            "status": "ok",
            "summary": summary,
            "warnings": warnings,
            "manifest": manifest,
        }

    query = str(params.get("query") or "").strip()
    if not query:
        raise ValueError("Provide a non-empty 'query' for OceanGraph retrieval.")
    top_k = max(1, min(int(params.get("top_k") or 6), 20))

    if params.get("evidence_path"):
        ev_path = resolve_input_path(params["evidence_path"], cwd=cwd)
        raw = json.loads(ev_path.read_text(encoding="utf-8"))
        items = raw if isinstance(raw, list) else raw.get("evidence") or raw.get("results") or []
        terms = query.casefold().split()
        items = [item for item in items if isinstance(item, dict)
                 and all(term in json.dumps(item, ensure_ascii=False).casefold() for term in terms)]
        summary = {"mode": mode, "query": query, "count": len(items), "source": "local_evidence_file"}
        manifest = write_manifest(
            run_dir,
            "oceangraph",
            params,
            inputs=[ev_path],
            summary=summary,
            source_meta={"evidence_sha256": sha256_file(ev_path)},
        )
        return {
            "action": "oceangraph",
            "status": "ok",
            "summary": summary,
            "citations": items[:top_k],
            "warnings": warnings,
            "manifest": manifest,
        }

    cli = _locate_oceangraph_cli()
    if not cli:
        raise RuntimeError("OceanGraph CLI is not installed in the active Python environment.")

    cmd_map = {
        "search_papers": "search-papers",
        "search_events": "search-events",
        "search_evidence": "search-evidence",
    }
    subcmd = cmd_map.get(mode, "search-evidence")
    og_runs_dir = run_dir / "og_runs"
    og_runs_dir.mkdir(parents=True, exist_ok=True)
    cmd = [*cli, "--runs-dir", str(og_runs_dir), subcmd, "--query", query, "--top-k", str(top_k)]
    if params.get("start_date"):
        cmd.extend(["--start-date", str(params["start_date"])])
    if params.get("end_date"):
        cmd.extend(["--end-date", str(params["end_date"])])

    proc = subprocess.run(cmd, env=resolve_oceangraph_env(), capture_output=True, text=True, timeout=120, check=False)
    if proc.returncode != 0:
        err_msg = (proc.stderr or proc.stdout or "OceanGraph CLI invocation failed").strip()
        raise RuntimeError(err_msg)

    evidence_files = sorted(og_runs_dir.rglob("evidence.json"))
    citations: list[dict[str, Any]] = []
    ev_hash = None
    if evidence_files:
        ev_file = evidence_files[-1]
        ev_hash = sha256_file(ev_file)
        loaded = json.loads(ev_file.read_text(encoding="utf-8"))
        citations = loaded if isinstance(loaded, list) else loaded.get("evidence") or loaded.get("results") or []

    summary = {"mode": mode, "query": query, "count": len(citations), "cli_output": proc.stdout.strip()[:400]}
    manifest = write_manifest(
        run_dir,
        "oceangraph",
        params,
        outputs=evidence_files,
        summary=summary,
        warnings=warnings,
        source_meta={"evidence_sha256": ev_hash},
    )
    return {
        "action": "oceangraph",
        "status": "ok",
        "summary": summary,
        "citations": citations[:top_k],
        "warnings": warnings,
        "manifest": manifest,
    }
