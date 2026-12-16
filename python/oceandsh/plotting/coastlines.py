"""Offline Natural Earth 50m coastline polygons and land masking utilities."""

from __future__ import annotations

from functools import lru_cache
import json
from pathlib import Path
from typing import Any
from matplotlib.collections import PolyCollection
from matplotlib.path import Path as MplPath
import numpy as np

_DATA_PATH = Path(__file__).with_name("land_50m.json")


@lru_cache(maxsize=1)
def load_land_polygons() -> list[dict[str, Any]]:
    """Load bundled Natural Earth 50m land polygons from JSON."""
    if not _DATA_PATH.is_file():
        return []
    raw = json.loads(_DATA_PATH.read_text(encoding="utf-8"))
    return raw.get("polygons", [])


def _intersects(bbox_a: list[float], lon_min: float, lon_max: float, lat_min: float, lat_max: float) -> bool:
    ax0, ay0, ax1, ay1 = bbox_a
    return not (ax1 < lon_min or ax0 > lon_max or ay1 < lat_min or ay0 > lat_max)


def draw_land_mask(
    ax,
    lon_min: float,
    lon_max: float,
    lat_min: float,
    lat_max: float,
    facecolor: str = "#DCE3EA",
    edgecolor: str = "#475569",
    linewidth: float = 0.7,
    zorder: int = 3,
) -> None:
    """Draw Natural Earth 50m land polygons clipped cleanly to map extent."""
    polys: list[np.ndarray] = []
    shifts = (0.0, 360.0) if lon_max > 180.0 else ((-360.0, 0.0) if lon_min < -180.0 else (0.0,))
    for shift in shifts:
        q0, q1 = lon_min - shift, lon_max - shift
        for poly in load_land_polygons():
            if not _intersects(poly["bbox"], q0 - 0.5, q1 + 0.5, lat_min - 0.5, lat_max + 0.5):
                continue
            rings = poly.get("rings") or []
            if not rings:
                continue
            arr = np.asarray(rings[0], dtype=float)
            if shift:
                arr = arr.copy()
                arr[:, 0] += shift
            polys.append(arr)

    if polys:
        coll = PolyCollection(
            polys,
            facecolor=facecolor,
            edgecolor=edgecolor,
            linewidth=linewidth,
            zorder=zorder,
        )
        ax.add_collection(coll)


def compute_land_mask(lon2: np.ndarray, lat2: np.ndarray) -> np.ndarray:
    """Return boolean land mask over 2D lon/lat grids using bundled Natural Earth 50m polygons."""
    lon_min, lon_max = float(np.nanmin(lon2)), float(np.nanmax(lon2))
    lat_min, lat_max = float(np.nanmin(lat2)), float(np.nanmax(lat2))
    pts = np.column_stack([lon2.ravel(), lat2.ravel()])
    mask = np.zeros(pts.shape[0], dtype=bool)

    for poly in load_land_polygons():
        if not _intersects(poly["bbox"], lon_min, lon_max, lat_min, lat_max):
            continue
        rings = poly.get("rings") or []
        if not rings:
            continue
        inside = MplPath(np.asarray(rings[0], dtype=float)).contains_points(pts)
        # Exclude interior island lakes/holes if present
        for hole in rings[1:]:
            inside &= ~MplPath(np.asarray(hole, dtype=float)).contains_points(pts)
        mask |= inside

    return mask.reshape(lon2.shape)
