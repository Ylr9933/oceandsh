"""Ocean data acquisition from NOAA ERDDAP and Argo GDAC."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from ..core.provenance import create_data_dir, create_run_dir, write_manifest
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
    data_dir = create_data_dir("noaa", cwd=cwd)
    out_nc = data_dir / f"{dataset_id}_{variable}_{d_start.isoformat()}_{d_end.isoformat()}.nc"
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
        "path": str(out_nc.resolve()),
        "output_path": str(out_nc.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "download",
        params,
        outputs=[out_nc],
        summary=summary,
        warnings=warnings,
        source_meta={"url": url, "provider": "NOAA CoastWatch ERDDAP", "origin": "noaa"},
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
    candidate_dacs = [dac]
    for alt in ("coriolis", "aoml", "csio", "jma", "csiro", "incois", "kma", "meds", "bodc"):
        if alt not in candidate_dacs:
            candidate_dacs.append(alt)

    payload: bytes | None = None
    used_url = ""
    used_dac = dac
    errors: list[str] = []
    for try_idx, try_dac in enumerate(candidate_dacs):
        mirrors = [f"https://data-argo.ifremer.fr/dac/{try_dac}/{wmo}/profiles/{filename}"]
        if try_idx == 0:
            mirrors.append(f"https://usgodae.org/pub/outgoing/argo/dac/{try_dac}/{wmo}/profiles/{filename}")
        for url in mirrors:
            try:
                payload = _fetch_bytes(url, timeout=45 if try_idx == 0 else 12)
                used_url = url
                used_dac = try_dac
                break
            except (HTTPError, URLError, TimeoutError) as exc:
                errors.append(f"{url}: {exc}")
        if payload is not None:
            break

    dac = used_dac
    if payload is None:
        raise RuntimeError(f"Unable to fetch Argo profile {dac}/{wmo} cycle {cycle} ({mode}): {'; '.join(errors)}")

    run_dir = create_run_dir(cwd=cwd)
    data_dir = create_data_dir("argo", cwd=cwd)
    out_nc = data_dir / filename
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
        "path": str(out_nc.resolve()),
        "output_path": str(out_nc.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "float",
        params,
        outputs=[out_nc],
        summary=summary,
        warnings=warnings,
        source_meta={"url": used_url, "provider": "Argo GDAC", "origin": "argo"},
    )
    return {
        "action": "float",
        "status": "ok",
        "summary": summary,
        "artifacts": {"dataset_nc": str(out_nc.resolve())},
        "warnings": warnings,
        "manifest": manifest,
    }


_ARGO_CENTER_TO_DAC: dict[str, str] = {
    "HZ": "csio",
    "JM": "jma",
    "KM": "kma",
    "CS": "csiro",
    "IN": "incois",
    "IF": "coriolis",
    "AO": "aoml",
    "ME": "meds",
    "BO": "bodc",
    "NM": "nmdis",
    "KO": "kordi",
}


def discover_argo_floats(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Discover real Argo floats inside [west, south, east, north] via NOAA ERDDAP with curated fallback."""
    from ..core.catalog import CURATED_ARGO_FLOATS

    west, south, east, north = validate_bbox(params.get("bbox") or [105, 3, 122, 24])
    limit = max(1, min(int(params.get("limit") or 12), 40))
    floats: list[dict[str, Any]] = []
    warnings: list[str] = []
    source = "NOAA ERDDAP ArgoFloats"

    # Query recent cycles in bbox via ERDDAP tabledap including data_center
    if west <= east:
        lon_clause = f"&longitude>={west}&longitude<={east}"
    else:
        lon_clause = f"&longitude>={west}&longitude<=180"
    erddap_url = (
        "https://coastwatch.pfeg.noaa.gov/erddap/tabledap/ArgoFloats.json?"
        f"platform_number,cycle_number,latitude,longitude,time,data_center"
        f"&latitude>={south}&latitude<={north}{lon_clause}&orderByMax(%22time%22)"
    )
    try:
        raw = json.loads(_fetch_bytes(erddap_url, timeout=18).decode("utf-8"))
        cols = raw.get("table", {}).get("columnNames", [])
        rows = raw.get("table", {}).get("rows", [])
        idx_wmo = cols.index("platform_number") if "platform_number" in cols else 0
        idx_cyc = cols.index("cycle_number") if "cycle_number" in cols else 1
        idx_lat = cols.index("latitude") if "latitude" in cols else 2
        idx_lon = cols.index("longitude") if "longitude" in cols else 3
        idx_time = cols.index("time") if "time" in cols else 4
        idx_dc = cols.index("data_center") if "data_center" in cols else -1
        seen = set()
        for r in rows:
            wmo = str(r[idx_wmo]).strip()
            if not wmo or wmo in seen:
                continue
            seen.add(wmo)
            dc_code = str(r[idx_dc]).strip().upper() if idx_dc >= 0 and r[idx_dc] else ""
            dac = _ARGO_CENTER_TO_DAC.get(dc_code) or ("coriolis" if wmo.startswith(("690", "390", "790")) else "aoml")
            floats.append({
                "wmo": wmo,
                "dac": dac,
                "cycle": int(r[idx_cyc] or 1),
                "mode": "D",
                "lat": round(float(r[idx_lat]), 3),
                "lon": round(float(r[idx_lon]), 3),
                "time": str(r[idx_time])[:10],
                "region": f"Observed Argo ({dc_code or dac.upper()})",
            })
            if len(floats) >= limit:
                break
    except Exception as exc:  # noqa: BLE001
        warnings.append(f"Live ERDDAP float index unavailable ({type(exc).__name__}); showing georeferenced curated Argo floats.")

    if not floats:
        source = "Curated Global Argo Directory"
        lat_c = 0.5 * (south + north)
        lon_c = 0.5 * (west + east)

        def _in_bbox(f_lat: float, f_lon: float) -> bool:
            if not (south <= f_lat <= north):
                return False
            return (west <= f_lon <= east) if west <= east else (f_lon >= west or f_lon <= east)

        ranked = sorted(
            CURATED_ARGO_FLOATS,
            key=lambda f: (
                0 if _in_bbox(float(f["lat"]), float(f["lon"])) else 1,
                (float(f["lat"]) - lat_c) ** 2 + (float(f["lon"]) - lon_c) ** 2,
            ),
        )
        floats = [
            {
                "wmo": f["wmo"],
                "dac": f["dac"],
                "cycle": f["cycle"],
                "mode": f["mode"],
                "lat": float(f["lat"]),
                "lon": float(f["lon"]),
                "time": "Delayed-mode",
                "region": f["region"],
            }
            for f in ranked[:limit]
        ]

    run_dir = create_run_dir(cwd=cwd)
    summary = {"bbox": [west, south, east, north], "count": len(floats), "source": source}
    manifest = write_manifest(run_dir, "float_search", params, summary=summary, warnings=warnings)
    return {
        "action": "float_search",
        "status": "ok",
        "summary": summary,
        "floats": floats,
        "warnings": warnings,
        "manifest": manifest,
    }
