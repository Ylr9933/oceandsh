"""Shared Matplotlib styling, coordinate tick formatting, and figure saving."""

from __future__ import annotations

from pathlib import Path
import cmocean
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter


def apply_editorial_style() -> None:
    """Configure clean editorial typography and subtle oceanographic gridlines."""
    plt.rcParams.update({
        "figure.facecolor": "#FFFFFF",
        "axes.facecolor": "#F7F9FB",
        "axes.edgecolor": "#CBD5E1",
        "axes.linewidth": 0.9,
        "axes.grid": True,
        "grid.color": "#E2E8F0",
        "grid.linewidth": 0.6,
        "grid.alpha": 0.8,
        "font.family": "DejaVu Sans",
        "font.size": 10,
        "axes.titlesize": 11.5,
        "axes.titleweight": "semibold",
        "axes.labelsize": 10,
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
        "legend.frameon": True,
        "legend.facecolor": "#FFFFFF",
        "legend.edgecolor": "#E2E8F0",
        "savefig.dpi": 280,
    })


def pick_cmap(var_name: str, requested: str | None = None):
    """Select an appropriate cmocean perceptual colormap."""
    if requested:
        req = requested.strip().lower()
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


def fmt_lon(x: float, _pos: int | None = None) -> str:
    lon = ((x + 180.0) % 360.0) - 180.0
    if abs(lon) < 1e-6 or abs(abs(lon) - 180.0) < 1e-6:
        return f"{abs(lon):.0f} deg"
    hemi = "E" if lon > 0 else "W"
    return f"{abs(lon):.1f} {hemi}" if abs(lon % 1) > 1e-3 else f"{abs(lon):.0f} {hemi}"


def fmt_lat(y: float, _pos: int | None = None) -> str:
    if abs(y) < 1e-6:
        return "EQ"
    hemi = "N" if y > 0 else "S"
    return f"{abs(y):.1f} {hemi}" if abs(y % 1) > 1e-3 else f"{abs(y):.0f} {hemi}"


def apply_geo_ticks(ax) -> None:
    ax.xaxis.set_major_formatter(FuncFormatter(fmt_lon))
    ax.yaxis.set_major_formatter(FuncFormatter(fmt_lat))


def save_figure_pair(fig: plt.Figure, run_dir: Path, stem: str) -> tuple[Path, Path]:
    """Export both high-DPI PNG and vector PDF, then close figure cleanly."""
    png_path = run_dir / f"{stem}.png"
    pdf_path = run_dir / f"{stem}.pdf"
    fig.savefig(png_path, bbox_inches="tight", dpi=260)
    fig.savefig(pdf_path, bbox_inches="tight")
    plt.close(fig)
    return png_path, pdf_path
