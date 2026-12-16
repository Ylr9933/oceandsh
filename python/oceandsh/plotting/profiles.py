"""Argo 4-panel hydrographic profile and TEOS-10 T-S diagram with sigma-0 isopycnals."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import gsw
import matplotlib.pyplot as plt
import numpy as np

from .style import apply_editorial_style, save_figure_pair


def render_argo_figures(
    arrays: dict[str, Any],
    summary: dict[str, Any],
    run_dir: Path,
) -> tuple[Path, Path, Path, Path]:
    """Render 4-panel Argo hydrographic profile and T-S diagram with isopycnals."""
    apply_editorial_style()

    p = arrays["p"]
    ct = arrays["ct"]
    sa = arrays["sa"]
    sigma0 = arrays["sigma0"]
    n2 = arrays["n2"]
    p_mid = arrays["p_mid"]
    mld_p = arrays["mld_dbar"]
    ild_p = arrays["ild_dbar"]

    # 1. 4-panel hydrographic profile
    fig, axes = plt.subplots(1, 4, figsize=(12.2, 5.4), sharey=True)
    panels = [
        (ct, p, "Conservative Temp [deg C]", "#C85A32"),
        (sa, p, "Absolute Salinity [g/kg]", "#0B4F6C"),
        (sigma0, p, "Sigma-0 [kg/m^3]", "#1E3A8A"),
        (np.clip(n2, -1e-4, None) * 1e4, p_mid, "N^2 [10^-4 s^-2]", "#0F766E"),
    ]
    for ax, (x_v, y_v, xlabel, col) in zip(axes, panels):
        ax.plot(x_v, y_v, color=col, linewidth=1.8)
        ax.axhline(mld_p, color="#0F172A", linestyle="--", linewidth=1.0, label=f"MLD ({mld_p:.1f} dbar)")
        if abs(ild_p - mld_p) > 2.0:
            ax.axhline(ild_p, color="#D97706", linestyle=":", linewidth=1.0, label=f"ILD ({ild_p:.1f} dbar)")
        ax.set_xlabel(xlabel)
    axes[0].invert_yaxis()
    axes[0].set_ylabel("Sea Pressure [dbar]")
    axes[0].legend(loc="lower right", fontsize=8)
    fig.suptitle(
        f"Argo Hydrographic Profile ({summary['lat']}N, {summary['lon']}E) — "
        f"{summary['valid_levels']} valid levels | MLD {summary['mld_m']} m | BLT {summary['blt_m']} m",
        fontsize=11.5,
        fontweight="semibold",
        y=0.99,
    )
    fig.tight_layout()
    prof_png, prof_pdf = save_figure_pair(fig, run_dir, "argo_profile")

    # 2. T-S Diagram with sigma0 isopycnal contours
    fig_ts, ax_ts = plt.subplots(figsize=(6.8, 5.6))
    sa_pad = max(0.3, 0.08 * (np.max(sa) - np.min(sa)))
    ct_pad = max(1.0, 0.08 * (np.max(ct) - np.min(ct)))
    sa_grid = np.linspace(np.min(sa) - sa_pad, np.max(sa) + sa_pad, 80)
    ct_grid = np.linspace(np.min(ct) - ct_pad, np.max(ct) + ct_pad, 80)
    sg, tg = np.meshgrid(sa_grid, ct_grid)
    sig_grid = gsw.sigma0(sg, tg)

    cs = ax_ts.contour(sa_grid, ct_grid, sig_grid, levels=10, colors="#94A3B8", linewidths=0.8, linestyles="--")
    ax_ts.clabel(cs, inline=True, fontsize=8, fmt="%.1f")

    sc = ax_ts.scatter(sa, ct, c=p, cmap="viridis_r", s=26, edgecolor="#0F172A", linewidth=0.35, zorder=4)
    ax_ts.plot(sa, ct, color="#334155", linewidth=0.8, alpha=0.5, zorder=3)
    cbar = fig_ts.colorbar(sc, ax=ax_ts, pad=0.025)
    cbar.set_label("Sea Pressure [dbar]")
    ax_ts.set_xlabel("Absolute Salinity S_A [g/kg]")
    ax_ts.set_ylabel("Conservative Temperature Theta [deg C]")
    ax_ts.set_title("TEOS-10 T-S Diagram with Sigma-0 Isopycnals", loc="left")
    ts_png, ts_pdf = save_figure_pair(fig_ts, run_dir, "ts_diagram")

    return prof_png, prof_pdf, ts_png, ts_pdf
