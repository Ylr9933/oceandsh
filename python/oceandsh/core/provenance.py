"""Run provenance, SHA-256 hashing, and manifest verification."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import importlib.metadata
import json
import math
from pathlib import Path
import platform
import uuid
from typing import Any


TRACKED_PACKAGES = (
    "numpy",
    "scipy",
    "xarray",
    "netCDF4",
    "h5netcdf",
    "h5py",
    "matplotlib",
    "gsw",
    "cmocean",
    "pandas",
    "oceandsh",
    "oceangraph",
)


def sha256_file(path: str | Path) -> str:
    """Compute hex SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def collect_software_versions() -> dict[str, str]:
    """Collect installed Python and scientific library versions."""
    versions: dict[str, str] = {
        "python": platform.python_version(),
        "platform": platform.platform(),
    }
    for pkg in TRACKED_PACKAGES:
        try:
            versions[pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError:
            continue
    return versions


def create_run_dir(cwd: str | Path | None = None, base_dir: str | Path | None = None) -> Path:
    """Create a deterministic isolated run directory under <cwd>/artifacts/ocean."""
    root = Path(base_dir) if base_dir else (Path(cwd) if cwd else Path.cwd()) / "artifacts" / "ocean"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
    run_id = f"run-{stamp}-{uuid.uuid4().hex[:8]}"
    run_dir = root / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    return run_dir


def create_data_dir(category: str, cwd: str | Path | None = None) -> Path:
    """Return a categorized data directory under <cwd>/data/ocean/<category>."""
    safe_cat = "".join(ch for ch in str(category).lower() if ch.isalnum() or ch in {"_", "-"}) or "general"
    data_dir = (Path(cwd) if cwd else Path.cwd()) / "data" / "ocean" / safe_cat
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def json_safe(value: Any) -> Any:
    """Represent undefined numerical diagnostics as JSON null for all clients."""
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    return value


def write_manifest(
    run_dir: Path,
    action: str,
    params: dict[str, Any],
    *,
    inputs: list[str | Path] | None = None,
    outputs: list[str | Path] | None = None,
    summary: dict[str, Any] | None = None,
    warnings: list[str] | None = None,
    source_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Write manifest.json with input/output SHA-256 hashes and software versions."""
    input_records = []
    for item in inputs or []:
        p = Path(item)
        if p.is_file():
            input_records.append({
                "path": str(p.resolve()),
                "name": p.name,
                "bytes": p.stat().st_size,
                "sha256": sha256_file(p),
            })

    output_records = []
    for item in outputs or []:
        p = Path(item)
        if p.is_file():
            output_records.append({
                "path": str(p.resolve()),
                "name": p.name,
                "bytes": p.stat().st_size,
                "sha256": sha256_file(p),
            })

    manifest = {
        "schema_version": "2.0",
        "run_id": run_dir.name,
        "run_dir": str(run_dir.resolve()),
        "action": action,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "params": params,
        "inputs": input_records,
        "outputs": output_records,
        "summary": summary or {},
        "warnings": warnings or [],
        "source": source_meta or {},
        "software": collect_software_versions(),
    }
    manifest_path = run_dir / "manifest.json"
    manifest_path.write_text(json.dumps(json_safe(manifest), indent=2, default=str, allow_nan=False), encoding="utf-8")
    manifest["manifest_path"] = str(manifest_path.resolve())
    return manifest


def verify_manifest(manifest_path: str | Path) -> dict[str, Any]:
    """Verify input and output files referenced in a manifest against recorded SHA-256 hashes."""
    p = Path(manifest_path)
    if not p.is_file():
        raise FileNotFoundError(f"Manifest not found: {p}")
    data = json.loads(p.read_text(encoding="utf-8"))
    checks: list[dict[str, Any]] = []
    all_ok = True

    for section in ("inputs", "outputs"):
        for rec in data.get(section, []):
            target = Path(rec["path"])
            exists = target.is_file()
            actual_hash = sha256_file(target) if exists else None
            matched = exists and actual_hash == rec.get("sha256")
            if not matched:
                all_ok = False
            checks.append({
                "section": section,
                "path": rec["path"],
                "exists": exists,
                "expected_sha256": rec.get("sha256"),
                "actual_sha256": actual_hash,
                "matched": matched,
            })

    return {
        "manifest": data,
        "verified": all_ok,
        "checks": checks,
    }
