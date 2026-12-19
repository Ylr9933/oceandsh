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

    mld_prefix = "≥" if summary.get("mld_lower_bound") else ""
    ild_prefix = "≥" if summary.get("ild_lower_bound") else ""
    blt_label = f"{summary['blt_m']} m" if summary.get("blt_m") is not None else "unresolved"

    # 1. 4-panel hydrographic profile
    fig, axes = plt.subplots(1, 4, figsize=(12.6, 5.6), sharey=True)
    panels = [
        (ct, p, r"Conservative Temp $\Theta$ [$\degree$C]", "#C85A32"),
        (sa, p, r"Absolute Salinity $S_A$ [g kg$^{-1}$]", "#0B4F6C"),
        (sigma0, p, r"Potential Density $\sigma_0$ [kg m$^{-3}$]", "#1E3A8A"),
        (np.clip(n2, -1e-4, None) * 1e4, p_mid, r"Buoyancy Freq. $N^2$ [$10^{-4}$ s$^{-2}$]", "#0F766E"),
    ]
    for ax, (x_v, y_v, xlabel, col) in zip(axes, panels):
        ax.plot(x_v, y_v, color=col, linewidth=1.9)
        ax.axhline(mld_p, color="#0F172A", linestyle="--", linewidth=1.05, label=f"MLD ({mld_prefix}{mld_p:.1f} dbar)")
        if abs(ild_p - mld_p) > 2.0:
            ax.axhline(ild_p, color="#D97706", linestyle=":", linewidth=1.05, label=f"ILD ({ild_prefix}{ild_p:.1f} dbar)")
        ax.set_xlabel(xlabel)
    axes[0].invert_yaxis()
    axes[0].set_ylabel("Sea Pressure [dbar]")
    axes[0].legend(loc="lower right", fontsize=8.2)

    lat_s = f"{abs(summary['lat']):.2f}\u00b0{'N' if summary['lat'] >= 0 else 'S'}"
    lon_s = f"{abs(summary['lon']):.2f}\u00b0{'E' if summary['lon'] >= 0 else 'W'}"
    fig.suptitle(
        f"Argo TEOS-10 Hydrographic Profile ({lat_s}, {lon_s}) — "
        f"{summary['valid_levels']} valid levels | MLD {mld_prefix}{summary['mld_m']} m | BLT {blt_label}",
        fontsize=12.0,
        fontweight="bold",
        y=0.985,
    )
    fig.tight_layout(rect=(0, 0, 1, 0.94))
    prof_png, prof_pdf = save_figure_pair(fig, run_dir, "argo_profile")

    # 2. T-S Diagram with sigma0 isopycnal contours
    fig_ts, ax_ts = plt.subplots(figsize=(7.2, 5.8))
    sa_pad = max(0.38, 0.24 * (float(np.max(sa)) - float(np.min(sa))))
    ct_pad = max(1.2, 0.12 * (float(np.max(ct)) - float(np.min(ct))))
    sa_grid = np.linspace(np.min(sa) - sa_pad, np.max(sa) + sa_pad, 80)
    ct_grid = np.linspace(np.min(ct) - ct_pad, np.max(ct) + ct_pad, 80)
    sg, tg = np.meshgrid(sa_grid, ct_grid)
    sig_grid = gsw.sigma0(sg, tg)

    cs = ax_ts.contour(sa_grid, ct_grid, sig_grid, levels=10, colors="#64748B", linewidths=0.8, linestyles="--", alpha=0.7)
    ax_ts.clabel(cs, inline=True, inline_spacing=4, fontsize=8, fmt="%.1f")

    sc = ax_ts.scatter(sa, ct, c=p, cmap="viridis_r", s=28, edgecolor="#0F172A", linewidth=0.35, zorder=4)
    ax_ts.plot(sa, ct, color="#334155", linewidth=0.9, alpha=0.55, zorder=3)
    ax_ts.set_xlim(float(sa_grid[0]), float(sa_grid[-1]))
    ax_ts.set_ylim(float(ct_grid[0]), float(ct_grid[-1]))
    cbar = fig_ts.colorbar(sc, ax=ax_ts, pad=0.025)
    cbar.set_label("Sea Pressure [dbar]")
    ax_ts.set_xlabel(r"Absolute Salinity $S_A$ [g kg$^{-1}$]")
    ax_ts.set_ylabel(r"Conservative Temperature $\Theta$ [$\degree$C]")
    ax_ts.set_title(rf"TEOS-10 $\Theta$–$S_A$ ({lat_s}, {lon_s}) — $\sigma_0$ [kg m$^{{-3}}$]", loc="left", pad=10, fontweight="bold")
    ts_png, ts_pdf = save_figure_pair(fig_ts, run_dir, "ts_diagram")

    return prof_png, prof_pdf, ts_png, ts_pdf
