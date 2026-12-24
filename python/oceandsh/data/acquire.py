"""Ocean data acquisition from NOAA ERDDAP and Argo GDAC."""

from __future__ import annotations

import hashlib
import json
import re
import time
from datetime import date, timedelta
from tempfile import TemporaryDirectory

import xarray as xr
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from ..core.provenance import create_data_dir, create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, save_netcdf_dataset, validate_bbox, validate_date_range


ERDDAP_DATASETS: dict[str, dict[str, Any]] = {
    "noaa_oisst_v21": {
        "base": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.nc",
        "mirrors": [
            "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.nc",
            "https://upwell.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.nc",
        ],
        "variables": {"sst", "anom", "err", "ice"},
        "has_zlev": True,
        "lon_mode": "pm180",
        "time_suffix": ("T12:00:00Z", "T12:00:00Z"),
        "title": "NOAA OISST v2.1 Daily 0.25 deg",
    },
    "noaa_ersst_v5": {
        "base": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/nceiErsst5.nc",
        "mirrors": [
            "https://coastwatch.pfeg.noaa.gov/erddap/griddap/nceiErsst5.nc",
            "https://upwell.pfeg.noaa.gov/erddap/griddap/nceiErsst5.nc",
        ],
        "variables": {"sst", "ssta"},
        "has_zlev": False,
        "lon_mode": "0_360",
        "time_suffix": ("T00:00:00Z", "T23:59:59Z"),
        "title": "NOAA ERSST v5 Monthly 2.0 deg",
    },
}


def _fetch_bytes(url: str, timeout: int = 90, retries: int = 2, backoff_s: float = 1.5) -> bytes:
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        req = Request(url, headers={"User-Agent": "OceanGPT-DSH/0.2.0 (+https://github.com/oceandsh)"})
        try:
            with urlopen(req, timeout=timeout) as resp:  # noqa: S310
                return resp.read()
        except HTTPError as exc:
            if 400 <= exc.code < 500:
                raise
            last_exc = exc
        except (URLError, OSError, TimeoutError) as exc:
            last_exc = exc
        if attempt < retries:
            time.sleep(backoff_s * (attempt + 1))
    assert last_exc is not None
    raise last_exc


def split_date_chunks(start: date, end: date, max_days: int = 90) -> list[tuple[date, date]]:
    """Split a long date range into bounded chunks so annual ERDDAP subsets avoid SSL/timeout drops."""
    if start > end:
        return []
    chunks: list[tuple[date, date]] = []
    cur = start
    step = max(1, int(max_days))
    while cur <= end:
        nxt = min(end, cur + timedelta(days=step - 1))
        chunks.append((cur, nxt))
        cur = nxt + timedelta(days=1)
    return chunks


def _build_erddap_query(cfg: dict[str, Any], variable: str, d_start: date, d_end: date, south: float, north: float, west_q: float, east_q: float) -> str:
    t0 = f"{d_start.isoformat()}{cfg['time_suffix'][0]}"
    t1 = f"{d_end.isoformat()}{cfg['time_suffix'][1]}"
    if cfg["has_zlev"]:
        return f"{variable}[({t0}):1:({t1})][(0.0):1:(0.0)][({south}):1:({north})][({west_q}):1:({east_q})]"
    return f"{variable}[({t0}):1:({t1})][({south}):1:({north})][({west_q}):1:({east_q})]"


def _download_erddap_bytes(mirrors: list[str], query: str, timeout: int = 90) -> tuple[bytes, str]:
    encoded = quote(query, safe="[]():")
    last_exc: Exception | None = None
    for idx, base in enumerate(mirrors):
        url = f"{base}?{encoded}"
        try:
            return _fetch_bytes(url, timeout=timeout, retries=2 if idx == 0 else 1), url
        except (HTTPError, URLError, OSError, TimeoutError) as exc:
            last_exc = exc
    assert last_exc is not None
    raise last_exc


def _daily_oisst(directory, target, variable, start, end, bounds):
    """Bounded fallback for small requests when CoastWatch cannot serve a subset."""
    west, south, east, north = bounds
    pieces, urls = [], []
    for offset in range((end - start).days + 1):
        day = start + timedelta(days=offset)
        name = f"oisst-avhrr-v02r01.{day:%Y%m%d}.nc"
        url = f"https://www.ncei.noaa.gov/data/sea-surface-temperature-optimum-interpolation/v2.1/access/avhrr/{day:%Y%m}/{name}"
        urls.append(url)
        raw = directory / name
        raw.write_bytes(_fetch_bytes(url, timeout=30))
        with open_netcdf_dataset(raw) as ds:
            if str(ds.time.values[0])[:10] != day.isoformat():
                raise ValueError(f"Unexpected OISST observation date for {day}.")
            field = ds[[variable]].sel(lat=slice(south, north))
            lon = (field.lon - west) % 360 + west
            field = field.assign_coords(lon=lon.assign_attrs(ds.lon.attrs)).sortby("lon")
            field = field.sel(lon=slice(west, east))
            if not field.sizes["lon"] or not field.sizes["lat"]:
                raise ValueError("No OISST cell centers inside bounds. Expand the study area.")
            pieces.append(field.load())
    result = xr.concat(pieces, dim="time", combine_attrs="drop_conflicts")
    result.attrs.update(geospatial_lon_min=float(result.lon.min()), geospatial_lon_max=float(result.lon.max()),
                        geospatial_lat_min=float(result.lat.min()), geospatial_lat_max=float(result.lat.max()),
                        time_coverage_start=str(result.time.values[0]), time_coverage_end=str(result.time.values[-1]))
    save_netcdf_dataset(result, target)
    return urls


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

    query = _build_erddap_query(cfg, variable, d_start, d_end, south, north, west_q, east_q)
    mirrors = list(cfg.get("mirrors") or [cfg["base"]])
    url = f"{mirrors[0]}?{quote(query, safe='[]():')}"

    run_dir = create_run_dir(cwd=cwd)
    data_dir = create_data_dir("noaa", cwd=cwd)
    key = hashlib.sha256(url.encode()).hexdigest()[:16]
    out_nc = data_dir / f"{dataset_id}_{variable}_{d_start}_{d_end}_{key}.nc"
    provider = "NOAA CoastWatch ERDDAP"
    urls = [url]
    warnings = []
    # Validate in staging. A failed retry must not destroy an existing result.
    with TemporaryDirectory(dir=data_dir, prefix=".partial-") as tmp:
        tmp_dir = Path(tmp)
        staged = tmp_dir / "subset.nc"
        try:
            if west_q >= east_q:
                raise ValueError("Study area crosses the product longitude seam. Split into two requests.")
            if dataset_id == "noaa_oisst_v21" and (d_end - d_start).days > 92:
                chunks = split_date_chunks(d_start, d_end, max_days=90)
                pieces: list[xr.Dataset] = []
                chunk_urls: list[str] = []
                for idx, (c_start, c_end) in enumerate(chunks):
                    c_query = _build_erddap_query(cfg, variable, c_start, c_end, south, north, west_q, east_q)
                    payload, used_url = _download_erddap_bytes(mirrors, c_query, timeout=90)
                    chunk_urls.append(used_url)
                    c_path = tmp_dir / f"chunk_{idx:02d}.nc"
                    c_path.write_bytes(payload)
                    with open_netcdf_dataset(c_path) as c_ds:
                        if variable not in c_ds or not c_ds[variable].size:
                            raise ValueError(f"Empty chunk {c_start}..{c_end} for {variable}.")
                        pieces.append(c_ds.load())
                merged = xr.concat(pieces, dim="time", combine_attrs="drop_conflicts")
                if "time" in merged.coords:
                    _, unique_idx = merged["time"].to_index().factorize()
                    if len(set(unique_idx)) < merged.sizes["time"]:
                        merged = merged.isel(time=~merged["time"].to_index().duplicated(keep="first"))
                    merged = merged.sortby("time")
                save_netcdf_dataset(merged, staged)
                urls = chunk_urls
                dims = dict(merged.sizes)
                warnings.append(f"Downloaded in {len(chunks)} quarterly chunks to avoid ERDDAP request timeouts.")
            else:
                payload, used_url = _download_erddap_bytes(mirrors, query, timeout=90)
                urls = [used_url]
                staged.write_bytes(payload)
                with open_netcdf_dataset(staged) as ds:
                    if variable not in ds or not ds[variable].size:
                        raise ValueError(f"Empty or missing variable {variable} in ERDDAP response.")
                    dims = dict(ds.sizes)
            warnings.append("ERDDAP snaps bounds to nearest native grid centers. Inspect coordinates before averaging.")
        except (HTTPError, URLError, OSError, ValueError, TimeoutError) as exc:
            if dataset_id != "noaa_oisst_v21" or (d_end - d_start).days >= 7:
                raise RuntimeError(f"ERDDAP subset unavailable ({exc}). Retry with a narrower window, or try <=7 days for OISST NCEI fallback.") from exc
            provider = "NOAA NCEI OISST v2.1"
            urls = _daily_oisst(tmp_dir, staged, variable, d_start, d_end, (west, south, east, north))
            with open_netcdf_dataset(staged) as ds:
                dims = dict(ds.sizes)
            warnings.append("CoastWatch unavailable. Subset NCEI daily files by native grid centers within the requested bounds.")
        if out_nc.exists():
            out_nc = out_nc.with_stem(f"{out_nc.stem}_{run_dir.name}")
        staged.replace(out_nc)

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
        source_meta={"url": urls[0], "urls": urls, "provider": provider, "origin": "noaa"},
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
    cycle = int(params.get("cycle", 1))
    if not re.fullmatch(r"[0-9]{5,8}", wmo) or not re.fullmatch(r"[a-z0-9_-]+", dac) or not 0 <= cycle <= 9999:
        raise ValueError("Invalid Argo DAC, WMO or cycle number.")
    mode = str(params.get("mode") or "D").strip().upper()
    if mode not in {"D", "R", "A"}:
        raise ValueError("Argo mode must be 'D' (Delayed), 'R' (Real-time), or 'A' (Adjusted real-time).")

    # Adjusted real-time data is distributed in R files.
    filename = f"{'R' if mode == 'A' else mode}{wmo}_{cycle:03d}.nc"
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
    with TemporaryDirectory(dir=data_dir, prefix=".partial-") as tmp:
        staged = Path(tmp) / filename
        staged.write_bytes(payload)
        with open_netcdf_dataset(staged) as ds:
            n_prof = int(ds.sizes.get("N_PROF", 1))
            n_levels = int(ds.sizes.get("N_LEVELS", 0))
            if not n_levels or not ({"PRES", "PRES_ADJUSTED"} & set(ds.variables)):
                raise ValueError("Invalid Argo core profile.")
        if out_nc.exists():
            out_nc = out_nc.with_stem(f"{out_nc.stem}_{run_dir.name}")
        staged.replace(out_nc)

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
        f"&latitude>={south}&latitude<={north}{lon_clause}&orderByMax(%22platform_number,time%22)"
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
                "cycle": int(r[idx_cyc]),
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
            for f in ranked if _in_bbox(f["lat"], f["lon"])
        ][:limit]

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
