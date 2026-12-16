"""Extreme-event timelines (Hobday MHW / Hypoxia) and polar Taylor Diagram rendering."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from .style import apply_editorial_style, save_figure_pair


def render_events_figure(
    dates: pd.DatetimeIndex,
    values: np.ndarray,
    clim: np.ndarray,
    thresh: np.ndarray,
    summary: dict[str, Any],
    run_dir: Path,
) -> tuple[Path, Path]:
    """Render extreme event time series with seasonal climatology and shaded exceedance windows."""
    apply_editorial_style()
    mode = summary.get("mode", "mhw")
    # Display recent 365*2 days if series is multi-decade so events are legible
    if len(dates) > 730:
        sl = slice(-730, None)
        subtitle_note = "Showing final 2 years of record"
    else:
        sl = slice(None)
        subtitle_note = f"{len(dates)} time steps"

    d_sub = dates[sl]
    v_sub = values[sl]
    c_sub = clim[sl]
    t_sub = thresh[sl]

    fig, ax = plt.subplots(figsize=(9.2, 4.4))
    ax.plot(d_sub, v_sub, color="#0F172A", linewidth=1.1, label=summary.get("variable", "sst"))

    if mode in {"mhw", "mcs"}:
        ax.plot(d_sub, c_sub, color="#0B4F6C", linewidth=1.2, linestyle="-", label="Seasonal climatology")
        ax.plot(d_sub, t_sub, color="#D97706", linewidth=1.1, linestyle="--", label=f"P{summary.get('percentile', 90):.0f} threshold")
        exceed = (v_sub > t_sub) if mode == "mhw" else (v_sub < t_sub)
        fill_color = "#DC2626" if mode == "mhw" else "#2563EB"
        ax.fill_between(d_sub, t_sub, v_sub, where=exceed & np.isfinite(v_sub), color=fill_color, alpha=0.35, label=f"{mode.upper()} exceedance")
        title = f"Marine {'Heatwave' if mode == 'mhw' else 'Cold Spell'} Diagnostics ({summary['event_count']} events)"
    elif mode == "hypoxia":
        ax.axhline(float(summary.get("threshold", 2.0)), color="#DC2626", linestyle="--", linewidth=1.3, label=f"Hypoxia threshold ({summary.get('threshold', 2.0)})")
        ax.fill_between(d_sub, v_sub, t_sub, where=(v_sub < t_sub) & np.isfinite(v_sub), color="#DC2626", alpha=0.3, label="Hypoxic episode")
        title = f"Dissolved Oxygen Hypoxia Diagnostics ({summary['event_count']} events)"
    else:
        ax.plot(d_sub, t_sub, color="#DC2626", linestyle="--", linewidth=1.2, label="Threshold")
        ax.fill_between(d_sub, t_sub, v_sub, where=(v_sub > t_sub) & np.isfinite(v_sub), color="#DC2626", alpha=0.3)
        title = f"Ocean Anomaly Event Diagnostics ({summary['event_count']} events)"

    ax.set_ylabel(summary.get("variable", "value"))
    ax.set_title(f"{title} — {subtitle_note}", loc="left")
    ax.legend(loc="upper left", ncol=2, fontsize=8.5)
    fig.autofmt_xdate()
    return save_figure_pair(fig, run_dir, "events")


def render_taylor_diagram(models: dict[str, dict[str, Any]], run_dir: Path) -> tuple[Path, Path]:
    """Render a polar Taylor Diagram comparing multi-model std ratio, correlation, and cRMSE."""
    apply_editorial_style()
    fig = plt.figure(figsize=(7.6, 6.2))
    ax = fig.add_subplot(111, projection="polar")

    ax.set_thetamin(0)
    ax.set_thetamax(90)

    r_ticks = [0.2, 0.4, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99]
    ax.set_thetagrids([np.rad2deg(np.arccos(r)) for r in r_ticks], labels=[f"{r:.2f}" for r in r_ticks])

    max_std = max([1.35] + [float(m["std_ratio"]) * 1.15 for m in models.values()])
    ax.set_rlim(0, max_std)

    # Centered RMSE contours around reference point (r=1, theta=0)
    rs, ts = np.meshgrid(np.linspace(0, max_std, 120), np.linspace(0, np.pi / 2, 120))
    crmse_norm = np.sqrt(1.0 + rs ** 2 - 2.0 * rs * np.cos(ts))
    cs = ax.contour(ts, rs, crmse_norm, levels=[0.25, 0.5, 0.75, 1.0], colors="#94A3B8", linestyles=":", linewidths=0.9)
    ax.clabel(cs, inline=True, fontsize=8, fmt="%.2f")

    # Observation reference point
    ax.plot(0.0, 1.0, marker="*", markersize=14, color="#0F172A", linestyle="None", label="Observation (Ref)", zorder=5)

    palette = ["#0B4F6C", "#C85A32", "#0F766E", "#7C3AED", "#D97706"]
    markers = ["o", "s", "^", "D", "P"]
    for idx, (name, m) in enumerate(models.items()):
        r_val = float(np.clip(m["pearson_r"], -1.0, 1.0))
        theta = float(np.arccos(max(0.0, r_val)))
        rad = float(m["std_ratio"])
        ax.plot(
            theta,
            rad,
            marker=markers[idx % len(markers)],
            markersize=9,
            color=palette[idx % len(palette)],
            linestyle="None",
            label=f"{name} (r={m['pearson_r']:.3f}, RMSE={m['rmse']:.3f})",
            zorder=6,
        )

    ax.set_title("Normalized Taylor Diagram (Radius = Std Ratio, Angle = Correlation)", pad=18, loc="left")
    ax.legend(loc="upper right", bbox_to_anchor=(1.22, 1.05), fontsize=8.5)
    return save_figure_pair(fig, run_dir, "taylor_diagram")
