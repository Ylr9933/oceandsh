"""Input validation and Unicode-safe NetCDF opening helpers."""

from __future__ import annotations

from datetime import date
import os
from pathlib import Path
import shutil
import tempfile
from typing import Any
import xarray as xr


def resolve_input_path(raw_path: str | Path, cwd: str | Path | None = None) -> Path:
    """Resolve an existing file path from absolute or cwd-relative input."""
    candidate = Path(str(raw_path).strip())
    if not candidate.is_absolute() and cwd:
        candidate = Path(cwd) / candidate
    if not candidate.exists():
        raise FileNotFoundError(f"Dataset file not found: {candidate}")
    if not candidate.is_file():
        raise ValueError(f"Expected a file path, received directory: {candidate}")
    return candidate.resolve()


def open_netcdf_dataset(path: str | Path, **kwargs: Any) -> xr.Dataset:
    """Open a NetCDF/HDF5 dataset safely across engines and Windows Unicode paths."""
    target = Path(path)
    engines = ["netcdf4", "h5netcdf", "scipy"]
    last_err: Exception | None = None

    for engine in engines:
        try:
            ds = xr.open_dataset(target, engine=engine, **kwargs)
            ds.load()
            return ds
        except Exception as exc:  # noqa: BLE001
            last_err = exc

    # Windows netCDF4 C library can fail when paths contain non-ASCII characters.
    # Copy to an ASCII temporary file solely for read-only decoding, then close cleanly.
    tmp_dir = Path(tempfile.mkdtemp(prefix="oceandsh_nc_"))
    tmp_file = tmp_dir / f"dataset{target.suffix or '.nc'}"
    try:
        shutil.copy2(target, tmp_file)
        for engine in engines:
            try:
                ds = xr.open_dataset(tmp_file, engine=engine, **kwargs)
                ds.load()
                return ds
            except Exception as exc:  # noqa: BLE001
                last_err = exc
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    raise OSError(f"Unable to open NetCDF dataset '{target}': {last_err}")


def save_netcdf_dataset(ds: xr.Dataset, target: str | Path) -> Path:
    """Write an xarray Dataset safely even when target path has non-ASCII characters."""
    out = Path(target)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        ds.to_netcdf(out, engine="netcdf4")
        return out
    except Exception:  # noqa: BLE001
        pass
    try:
        ds.to_netcdf(out, engine="h5netcdf")
        return out
    except Exception:  # noqa: BLE001
        pass

    tmp_dir = Path(tempfile.mkdtemp(prefix="oceandsh_out_"))
    tmp_file = tmp_dir / "output.nc"
    try:
        ds.to_netcdf(tmp_file, engine="netcdf4")
        shutil.copy2(tmp_file, out)
        return out
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def validate_bbox(bbox: list[float] | tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    """Validate geographic bounding box [west, south, east, north]."""
    if not isinstance(bbox, (list, tuple)) or len(bbox) != 4:
        raise ValueError("bbox must be a 4-element [west, south, east, north] list.")
    west, south, east, north = (float(v) for v in bbox)
    if not (-180.0 <= west <= 360.0 and -180.0 <= east <= 360.0):
        raise ValueError("Longitude bounds must be within [-180, 360].")
    if not (-90.0 <= south < north <= 90.0):
        raise ValueError("Latitude bounds must satisfy -90 <= south < north <= 90.")
    if west >= east:
        raise ValueError("West longitude must be strictly less than east longitude.")
    return (west, south, east, north)


def validate_date_range(start: str, end: str) -> tuple[date, date]:
    """Validate ISO YYYY-MM-DD start and end dates."""
    try:
        d_start = date.fromisoformat(str(start).strip()[:10])
        d_end = date.fromisoformat(str(end).strip()[:10])
    except ValueError as exc:
        raise ValueError(f"Dates must follow ISO YYYY-MM-DD format: {exc}") from exc
    if d_start > d_end:
        raise ValueError(f"Start date {d_start} must not be after end date {d_end}.")
    return (d_start, d_end)


def resolve_oceangraph_env(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    """Build sanitized environment dictionary for optional OceanGraph CLI calls."""
    env = os.environ.copy()
    if extra_env:
        for k, v in extra_env.items():
            if v is not None:
                env[k] = str(v)
    return env
