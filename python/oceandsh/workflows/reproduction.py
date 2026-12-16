"""Paper-to-experiment planning and manifest-backed quantitative reproduction replay."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ..core.provenance import create_run_dir, verify_manifest, write_manifest


def _get_dotted(obj: dict[str, Any], dotted_key: str) -> Any:
    cur: Any = obj
    for part in dotted_key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            raise KeyError(f"Metric path '{dotted_key}' not found in result.")
    return cur


def run_reproduction(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Plan a paper experiment or replay a saved run manifest against a quantitative target."""
    mode = str(params.get("mode") or ("replay" if params.get("manifest_path") else "plan")).strip().lower()
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    if mode == "plan":
        paper = str(params.get("paper") or "Untitled Ocean Science Study").strip()
        confirmed = {
            "paper": paper,
            "dataset": params.get("dataset") or "Unspecified",
            "region_bbox": params.get("bbox"),
            "period": params.get("period"),
            "variables": params.get("variables") or [],
            "target_metric": params.get("metric"),
            "target_value": params.get("expected"),
            "tolerance": params.get("tolerance"),
        }
        inferred = {
            "qc_policy": params.get("qc_policy") or "IOOS QARTOD / Argo adjusted flags 1 & 2",
            "area_weighting": params.get("area_weighting") or "cos(latitude) unless cell_area provided",
            "vertical_ref_dbar": float(params.get("ref_pressure_dbar") or 10.0),
        }
        open_questions = [
            key for key, val in confirmed.items() if val is None or val == "" or val == []
        ]
        if open_questions:
            warnings.append(f"Open specification fields require researcher confirmation: {open_questions}")

        plan_doc = {
            "confirmed_specs": confirmed,
            "inferred_defaults": inferred,
            "open_questions": open_questions,
            "recommended_pipeline": [
                "ocean_inspect",
                "ocean_quality",
                params.get("action") or "ocean_argo",
                "ocean_reproduce",
                "ocean_report",
            ],
        }
        plan_path = run_dir / "reproduction_plan.json"
        plan_path.write_text(json.dumps(plan_doc, indent=2), encoding="utf-8")
        summary = {
            "mode": "plan",
            "paper": paper,
            "open_question_count": len(open_questions),
            "plan_path": str(plan_path.resolve()),
        }
        manifest = write_manifest(
            run_dir,
            "reproduce",
            params,
            outputs=[plan_path],
            summary=summary,
            warnings=warnings,
        )
        return {
            "action": "reproduce",
            "status": "ok",
            "summary": summary,
            "plan": plan_doc,
            "artifacts": {"plan_json": str(plan_path.resolve())},
            "warnings": warnings,
            "manifest": manifest,
        }

    manifest_path = Path(str(params["manifest_path"]))
    verification = verify_manifest(manifest_path)
    orig = verification["manifest"]
    if not verification["verified"]:
        warnings.append("One or more input/output SHA-256 hashes differed from the original manifest.")

    action = orig["action"]
    orig_params = dict(orig.get("params") or {})

    from ..engine import dispatch_action

    recomputed = dispatch_action(action, orig_params, cwd=cwd)
    metric_key = str(params.get("metric") or "").strip()
    if not metric_key:
        raise ValueError("Specify 'metric' (e.g., 'mld_m' or 'models.model_xihe.rmse') to compare.")

    actual_val = float(_get_dotted(recomputed.get("summary", {}), metric_key))
    expected_val = float(params["expected"])
    tol = float(params.get("tolerance") or 0.05)
    abs_err = abs(actual_val - expected_val)
    rel_err_pct = (100.0 * abs_err / abs(expected_val)) if abs(expected_val) > 1e-12 else 0.0
    passed = abs_err <= tol

    warnings.append(
        "Quantitative replay verifies numerical consistency of one saved calculation; it does not substitute for full peer-reviewed paper replication."
    )
    summary = {
        "mode": "replay",
        "replayed_action": action,
        "metric": metric_key,
        "expected": expected_val,
        "actual": round(actual_val, 6),
        "abs_diff": round(abs_err, 6),
        "rel_diff_pct": round(rel_err_pct, 3),
        "tolerance": tol,
        "passed": passed,
        "input_hashes_verified": verification["verified"],
    }
    manifest = write_manifest(
        run_dir,
        "reproduce",
        params,
        inputs=[manifest_path],
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "reproduce",
        "status": "ok" if passed else "mismatch",
        "summary": summary,
        "recomputed_run_id": recomputed.get("manifest", {}).get("run_id"),
        "warnings": warnings,
        "manifest": manifest,
    }
