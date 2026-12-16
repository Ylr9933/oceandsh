"""Ocean data acquisition from NOAA ERDDAP and Argo GDAC."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, validate_bbox, validate_date_range


ERDDAP_DATASETS: dict[str, dict[str, Any]] = {
    "noaa_oisst_v21": {
        "base": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.nc",
        "variables": {"sst", "anom", "err", "ice"},
        "has_zlev": True,
        "lon_mode": "pm180",
        "time_suffix": ("T12:00:00Z", "T12:00:00Z"),
        "title": "NOAA OISST v2.1 Daily 0.25 deg",
    },
    "noaa_ersst_v5": {
        "base": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/nceiErsst5.nc",
        "variables": {"sst", "ssta"},
        "has_zlev": False,
        "lon_mode": "0_360",
        "time_suffix": ("T00:00:00Z", "T23:59:59Z"),
        "title": "NOAA ERSST v5 Monthly 2.0 deg",
    },
}


def _fetch_bytes(url: str, timeout: int = 90) -> bytes:
    req = Request(url, headers={"User-Agent": "OceanDSH/0.2.0 (+https://github.com/oceandsh)"})
    with urlopen(req, timeout=timeout) as resp:  # noqa: S310
        return resp.read()


def download_erddap(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Download spatio-temporal subset of NOAA OISST v2.1 or ERSST v5 via ERDDAP."""
    dataset_id = str(params.get("dataset") or "noaa_oisst_v21").strip()
    if dataset_id not in ERDDAP_DATASETS:
        raise ValueError(f"Unsupported ERDDAP dataset '{dataset_id}'. Choose from {list(ERDDAP_DATASETS)}.")
    cfg = ERDDAP_DATASETS[dataset_id]
    variable = str(params.get("variable") or "sst").strip()
    if variable not in cfg["variables"]:
        raise ValueError(f"Variable '{variable}' not available in {dataset_id}. Allowed: {sorted(cfg['variables'])}.")

    west, south, east, north = validate_bbox(params["bbox"])
    d_start, d_end = validate_date_range(params["start"], params["end"])

    if cfg["lon_mode"] == "0_360":
        west_q = west % 360.0 if west < 0 else west
        east_q = east % 360.0 if east < 0 else east
    else:
        west_q = ((west + 180.0) % 360.0) - 180.0 if west > 180.0 else west
        east_q = ((east + 180.0) % 360.0) - 180.0 if east > 180.0 else east

    t0 = f"{d_start.isoformat()}{cfg['time_suffix'][0]}"
    t1 = f"{d_end.isoformat()}{cfg['time_suffix'][1]}"
    if cfg["has_zlev"]:
        query = f"{variable}[({t0}):1:({t1})][(0.0):1:(0.0)][({south}):1:({north})][({west_q}):1:({east_q})]"
    else:
        query = f"{variable}[({t0}):1:({t1})][({south}):1:({north})][({west_q}):1:({east_q})]"
    url = f"{cfg['base']}?{quote(query, safe='[]():')}"

    run_dir = create_run_dir(cwd=cwd)
    out_nc = run_dir / f"{dataset_id}_{variable}_{d_start.isoformat()}_{d_end.isoformat()}.nc"
    payload = _fetch_bytes(url, timeout=120)
    out_nc.write_bytes(payload)

    # Verify downloaded NetCDF integrity
    ds = open_netcdf_dataset(out_nc)
    try:
        dims = {k: int(v) for k, v in ds.sizes.items()}
    finally:
        ds.close()

    warnings = [
        "ERDDAP griddap snaps requested bbox bounds to nearest native grid centers; inspect coordinates before spatial averaging."
    ]
    summary = {
        "dataset": cfg["title"],
        "variable": variable,
        "bbox": [west, south, east, north],
        "start": d_start.isoformat(),
        "end": d_end.isoformat(),
        "dimensions": dims,
        "bytes": out_nc.stat().st_size,
        "output_path": str(out_nc.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "download",
        params,
        outputs=[out_nc],
        summary=summary,
        warnings=warnings,
        source_meta={"url": url, "provider": "NOAA CoastWatch ERDDAP"},
    )
    return {
        "action": "download",
        "status": "ok",
        "summary": summary,
        "artifacts": {"dataset_nc": str(out_nc.resolve())},
        "warnings": warnings,
        "manifest": manifest,
    }


def search_erddap(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Query NOAA CoastWatch ERDDAP catalog for matching gridded/tabular ocean datasets."""
    query_text = str(params.get("query") or "sea surface temperature").strip()
    limit = max(1, min(int(params.get("limit") or 12), 40))
    qs = urlencode({"searchFor": query_text, "page": 1, "itemsPerPage": limit})
    url = f"https://coastwatch.pfeg.noaa.gov/erddap/search/index.json?{qs}"

    raw = json.loads(_fetch_bytes(url, timeout=45).decode("utf-8"))
    table = raw.get("table", {})
    cols = table.get("columnNames", [])
    rows = table.get("rows", [])

    idx_id = cols.index("Dataset ID") if "Dataset ID" in cols else -1
    idx_title = cols.index("Title") if "Title" in cols else -1
    idx_inst = cols.index("Institution") if "Institution" in cols else -1
    idx_griddap = cols.index("griddap") if "griddap" in cols else -1
    idx_tabledap = cols.index("tabledap") if "tabledap" in cols else -1

    results = []
    for r in rows[:limit]:
        ds_id = r[idx_id] if idx_id >= 0 else ""
        results.append({
            "dataset_id": ds_id,
            "title": r[idx_title] if idx_title >= 0 else ds_id,
            "institution": r[idx_inst] if idx_inst >= 0 else "",
            "griddap_url": r[idx_griddap] if idx_griddap >= 0 else "",
            "tabledap_url": r[idx_tabledap] if idx_tabledap >= 0 else "",
        })

    run_dir = create_run_dir(cwd=cwd)
    summary = {"query": query_text, "count": len(results)}
    manifest = write_manifest(
        run_dir,
        "erddap_search",
        params,
        summary=summary,
        source_meta={"url": url, "provider": "NOAA CoastWatch ERDDAP"},
    )
    return {
        "action": "erddap_search",
        "status": "ok",
        "summary": summary,
        "results": results,
        "warnings": [],
        "manifest": manifest,
    }


def fetch_argo_float(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Download an official Argo GDAC core profile NetCDF file with primary/mirror fallback."""
    dac = str(params.get("dac") or "coriolis").strip().lower()
    wmo = str(params.get("wmo") or "6902746").strip()
    cycle = int(params.get("cycle") or 1)
    mode = str(params.get("mode") or "D").strip().upper()
    if mode not in {"D", "R", "A"}:
        raise ValueError("Argo mode must be 'D' (Delayed), 'R' (Real-time), or 'A' (Adjusted real-time).")

    filename = f"{mode}{wmo}_{cycle:03d}.nc"
    mirrors = [
        f"https://data-argo.ifremer.fr/dac/{dac}/{wmo}/profiles/{filename}",
        f"https://usgodae.org/pub/outgoing/argo/dac/{dac}/{wmo}/profiles/{filename}",
    ]

    payload: bytes | None = None
    used_url = ""
    errors: list[str] = []
    for url in mirrors:
        try:
            payload = _fetch_bytes(url, timeout=60)
            used_url = url
            break
        except (HTTPError, URLError, TimeoutError) as exc:
            errors.append(f"{url}: {exc}")

    if payload is None:
        raise RuntimeError(f"Unable to fetch Argo profile {dac}/{wmo} cycle {cycle} ({mode}): {'; '.join(errors)}")

    run_dir = create_run_dir(cwd=cwd)
    out_nc = run_dir / filename
    out_nc.write_bytes(payload)

    ds = open_netcdf_dataset(out_nc)
    try:
        n_prof = int(ds.sizes.get("N_PROF", 1))
        n_levels = int(ds.sizes.get("N_LEVELS", 0))
    finally:
        ds.close()

    warnings = [
        "Verify per-variable *_QC flags and cite the International Argo Program (https://argo.ucsd.edu) when publishing."
    ]
    summary = {
        "dac": dac,
        "wmo": wmo,
        "cycle": cycle,
        "mode": mode,
        "n_prof": n_prof,
        "n_levels": n_levels,
        "output_path": str(out_nc.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "float",
        params,
        outputs=[out_nc],
        summary=summary,
        warnings=warnings,
        source_meta={"url": used_url, "provider": "Argo GDAC"},
    )
    return {
        "action": "float",
        "status": "ok",
        "summary": summary,
        "artifacts": {"dataset_nc": str(out_nc.resolve())},
        "warnings": warnings,
        "manifest": manifest,
    }
