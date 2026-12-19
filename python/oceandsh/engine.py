"""Central action router for the OceanDSH Python scientific engine."""

from __future__ import annotations

import importlib
from pathlib import Path
from typing import Any, Callable

from .core.catalog import get_catalog
from .core.provenance import collect_software_versions
from .data.acquire import discover_argo_floats, download_erddap, fetch_argo_float, search_erddap
from .data.inspect import inspect_dataset, scan_dataset_headers
from .data.subset import subset_dataset
from .data.synthetic import generate_sample
from .plotting.fields import render_ocean_plot
from .science.forecast import forecast_persistence
from .science.argo import analyze_argo
from .science.evaluation import evaluate_forecasts
from .science.extremes import detect_extremes
from .science.qc import run_quality_control
from .science.statistics import compute_summary
from .workflows.codegen import generate_code, run_and_debug_code
from .workflows.oceangraph import oceangraph_bridge
from .workflows.report import build_report
from .workflows.reproduction import run_reproduction


def check_health(_params: dict[str, Any], _cwd: str | Path | None = None) -> dict[str, Any]:
    """Verify scientific Python dependencies and OceanGraph bridge availability."""
    modules = {}
    for mod in ("numpy", "scipy", "xarray", "netCDF4", "h5netcdf", "matplotlib", "gsw", "cmocean", "pandas", "oceangraph"):
        try:
            importlib.import_module(mod)
            modules[mod] = True
        except ImportError:
            modules[mod] = False

    core_ok = all(modules[m] for m in ("numpy", "scipy", "xarray", "netCDF4", "matplotlib", "gsw", "cmocean", "pandas"))
    return {
        "action": "health",
        "status": "ok" if core_ok else "degraded",
        "summary": {
            "ready": core_ok,
            "oceangraph_installed": modules["oceangraph"],
            "modules": modules,
            "software": collect_software_versions(),
        },
        "warnings": [] if core_ok else ["One or more core scientific Python libraries are missing."],
    }


def catalog_action(_params: dict[str, Any], _cwd: str | Path | None = None) -> dict[str, Any]:
    """Return ocean basin presets, data sources, and curated Argo references."""
    data = get_catalog()
    return {
        "action": "catalog",
        "status": "ok",
        "summary": {
            "basin_count": len(data["basins"]),
            "source_count": len(data["sources"]),
            "curated_argo_count": len(data["curated_argo"]),
        },
        "catalog": data,
        "warnings": [],
    }


ACTION_MAP: dict[str, Callable[[dict[str, Any], str | Path | None], dict[str, Any]]] = {
    "health": check_health,
    "catalog": catalog_action,
    "sample": generate_sample,
    "download": download_erddap,
    "erddap_search": search_erddap,
    "float": fetch_argo_float,
    "float_search": discover_argo_floats,
    "inspect": inspect_dataset,
    "scan_headers": scan_dataset_headers,
    "subset": subset_dataset,
    "summary": compute_summary,
    "quality": run_quality_control,
    "plot": render_ocean_plot,
    "argo": analyze_argo,
    "events": detect_extremes,
    "forecast": forecast_persistence,
    "evaluate": evaluate_forecasts,
    "code": generate_code,
    "run_code": run_and_debug_code,
    "reproduce": run_reproduction,
    "report": build_report,
    "oceangraph": oceangraph_bridge,
}


def dispatch_action(action: str, params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Dispatch an engine action safely and return structured result."""
    handler = ACTION_MAP.get(action)
    if not handler:
        raise ValueError(f"Unknown OceanDSH action '{action}'. Available: {sorted(ACTION_MAP)}")
    return handler(params, cwd)
