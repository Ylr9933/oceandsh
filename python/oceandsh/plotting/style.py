"""Shared Matplotlib styling, coordinate tick formatting, area weighting, and figure saving."""

from __future__ import annotations

from pathlib import Path
import cmocean
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter
import numpy as np


def apply_editorial_style() -> None:
    """Configure crisp JPO-grade editorial typography and subtle gridlines."""
    plt.rcParams.update({
        "figure.facecolor": "#FFFFFF",
        "axes.facecolor": "#F1F5F9",
        "axes.edgecolor": "#94A3B8",
        "axes.linewidth": 0.9,
        "axes.grid": True,
        "grid.color": "#CBD5E1",
        "grid.linewidth": 0.55,
        "grid.alpha": 0.65,
        "font.family": "DejaVu Sans",
        "font.size": 10,
        "axes.titlesize": 11.5,
        "axes.titleweight": "bold",
        "axes.labelsize": 10,
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
        "legend.frameon": True,
        "legend.facecolor": "#FFFFFF",
        "legend.edgecolor": "#CBD5E1",
        "savefig.dpi": 280,
    })


def pick_cmap(var_name: str, requested: str | None = None):
    """Select an appropriate cmocean perceptual colormap."""
    if requested:
        req = requested.strip().lower().removeprefix("cmo.")
        if hasattr(cmocean.cm, req):
            return getattr(cmocean.cm, req)
        return plt.get_cmap(requested)
    low = var_name.lower()
    if any(k in low for k in ("anom", "ssta", "sla", "ssh", "zos", "bias", "err")):
        return cmocean.cm.balance
    if any(k in low for k in ("sal", "psal", "sss", "so")):
        return cmocean.cm.haline
    if any(k in low for k in ("sig", "dens", "rho")):
        return cmocean.cm.dense
    if any(k in low for k in ("speed", "spd", "vel", "eke")):
        return cmocean.cm.speed
    if any(k in low for k in ("o2", "oxy", "doxy")):
        return cmocean.cm.oxy
    if "chl" in low:
        return cmocean.cm.algae
    if any(k in low for k in ("ice",)):
        return cmocean.cm.ice
    if any(k in low for k in ("depth", "bathy", "elev")):
        return cmocean.cm.deep
    return cmocean.cm.thermal


def cmap_key(var_name: str, requested: str | None = None) -> str:
    """Return short canonical perceptual colormap name for UI colorbar legends."""
    if requested and hasattr(cmocean.cm, requested.strip().lower().removeprefix("cmo.")):
        return requested.strip().lower().removeprefix("cmo.")
    low = var_name.lower()
    if any(k in low for k in ("anom", "ssta", "sla", "ssh", "zos", "bias", "err")):
        return "balance"
    if any(k in low for k in ("sal", "psal", "sss", "so")):
        return "haline"
    if any(k in low for k in ("sig", "dens", "rho")):
        return "dense"
    if any(k in low for k in ("speed", "spd", "vel", "eke")):
        return "speed"
    if any(k in low for k in ("o2", "oxy", "doxy")):
        return "oxy"
    if "chl" in low:
        return "algae"
    if any(k in low for k in ("depth", "bathy", "elev")):
        return "deep"
    return "thermal"


def is_diverging_cmap(cmap) -> bool:
    """Return True when the colormap is diverging and should be symmetrically centered at zero."""
    name = str(getattr(cmap, "name", "")).lower()
    return any(tok in name for tok in ("balance", "delta", "curl", "diff", "rdbu", "coolwarm", "bwr", "seismic"))


def fmt_lon(x: float, _pos: int | None = None) -> str:
    lon = ((x + 180.0) % 360.0) - 180.0
    if abs(lon) < 1e-6 or abs(abs(lon) - 180.0) < 1e-6:
        return f"{abs(lon):.0f}\u00b0"
    hemi = "E" if lon > 0 else "W"
    return f"{abs(lon):.1f}\u00b0{hemi}" if abs(lon % 1) > 1e-3 else f"{abs(lon):.0f}\u00b0{hemi}"


def fmt_lat(y: float, _pos: int | None = None) -> str:
    if abs(y) < 1e-6:
        return "EQ"
    hemi = "N" if y > 0 else "S"
    return f"{abs(y):.1f}\u00b0{hemi}" if abs(y % 1) > 1e-3 else f"{abs(y):.0f}\u00b0{hemi}"


def apply_geo_ticks(ax, lat_center: float | None = None) -> None:
    ax.xaxis.set_major_formatter(FuncFormatter(fmt_lon))
    ax.yaxis.set_major_formatter(FuncFormatter(fmt_lat))
    if lat_center is not None and -80.0 <= lat_center <= 80.0:
        ax.set_aspect(1.0 / max(0.25, float(np.cos(np.deg2rad(lat_center)))))


def weighted_spatial_mean(da, lat_name: str | None, spatial_dims: list[str]):
    """Reduce a DataArray across spatial dimensions using cos(lat) area weighting when available."""
    if not spatial_dims:
        return da, False
    if lat_name and lat_name in spatial_dims and ds_coord_1d(da, lat_name):
        lat_vals = np.asarray(da.coords[lat_name].values, dtype=float)
        w = np.cos(np.deg2rad(np.clip(lat_vals, -90, 90)))
        import xarray as xr
        w_da = xr.DataArray(w, coords={lat_name: da.coords[lat_name]}, dims=[lat_name])
        return da.weighted(w_da).mean(dim=spatial_dims, skipna=True), True
    return da.mean(dim=spatial_dims, skipna=True), False


def ds_coord_1d(da, coord_name: str) -> bool:
    return coord_name in da.coords and da.coords[coord_name].ndim == 1


def format_units(units: str | None) -> str:
    if not units:
        return ""
    u = str(units).strip()
    if u.lower() in {"degree_c", "degc", "celsius", "degrees_c"}:
        return "\u00b0C"
    if u.lower() in {"m s-1", "m/s"}:
        return "m s\u207b\u00b9"
    if u.lower() in {"psu", "practical_salinity_unit"}:
        return "PSU"
    if u.lower() in {"mg l-1", "mg/l"}:
        return "mg L\u207b\u00b9"
    return u


def save_figure_pair(fig: plt.Figure, run_dir: Path, stem: str) -> tuple[Path, Path]:
    """Export both high-DPI PNG and vector PDF, then close figure cleanly."""
    png_path = run_dir / f"{stem}.png"
    pdf_path = run_dir / f"{stem}.pdf"
    fig.savefig(png_path, bbox_inches="tight", dpi=260)
    fig.savefig(pdf_path, bbox_inches="tight")
    plt.close(fig)
    return png_path, pdf_path
