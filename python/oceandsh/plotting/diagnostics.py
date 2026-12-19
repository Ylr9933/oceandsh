"""Extreme-event timelines (Hobday MHW / Hypoxia) and polar Taylor Diagram rendering."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from .style import apply_editorial_style, format_units, save_figure_pair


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
    if len(dates) > 730:
        sl = slice(-730, None)
        subtitle_note = f"Final 2 years ({dates[sl][0].strftime('%Y-%m')} to {dates[sl][-1].strftime('%Y-%m')})"
    else:
        sl = slice(None)
        subtitle_note = f"{len(dates)} time steps"

    d_sub = dates[sl]
    v_sub = values[sl]
    c_sub = clim[sl]
    t_sub = thresh[sl]

    fig, ax = plt.subplots(figsize=(9.4, 4.6))
    var_label = summary.get("variable", "sst")
    units_str = format_units(summary.get("units") or "")
    curve_label = f"{var_label.upper()} Anomaly (ΔT)" if mode in {"sst_anomaly", "anomaly"} else var_label.upper()
    ax.plot(d_sub, v_sub, color="#0F172A", linewidth=1.15, label=curve_label)

    if mode in {"mhw", "mcs"}:
        ax.plot(d_sub, c_sub, color="#0B4F6C", linewidth=1.25, linestyle="-", label="Seasonal climatology")
        ax.plot(d_sub, t_sub, color="#D97706", linewidth=1.15, linestyle="--", label=f"P{summary.get('percentile', 90):.0f} threshold")
        exceed = (v_sub > t_sub) if mode == "mhw" else (v_sub < t_sub)
        fill_color = "#DC2626" if mode == "mhw" else "#2563EB"
        ax.fill_between(d_sub, t_sub, v_sub, where=exceed & np.isfinite(v_sub), color=fill_color, alpha=0.35, label=f"{mode.upper()} exceedance")
        title = f"Marine {'Heatwave' if mode == 'mhw' else 'Cold Spell'} Diagnostics ({summary['event_count']} events)"
        ax.set_ylabel(f"{var_label.upper()} [{units_str}]" if units_str else var_label.upper())
    elif mode in {"sst_anomaly", "anomaly"}:
        pos_th = float(t_sub[0]) if len(t_sub) else 0.5
        neg_th = -pos_th
        ax.axhline(0.0, color="#64748B", linewidth=1.0, linestyle="-", label="Climatological Zero")
        ax.axhline(pos_th, color="#D97706", linewidth=1.05, linestyle="--", label=f"+/- {summary.get('threshold_sigma', 1.5):.1f}σ ({pos_th:.2f}°C)")
        ax.axhline(neg_th, color="#2563EB", linewidth=1.05, linestyle="--")
        ax.fill_between(d_sub, 0.0, v_sub, where=(v_sub >= 0.0) & np.isfinite(v_sub), color="#DC2626", alpha=0.32, label="Warm Anomaly (+ΔT)")
        ax.fill_between(d_sub, 0.0, v_sub, where=(v_sub <= 0.0) & np.isfinite(v_sub), color="#2563EB", alpha=0.28, label="Cold Anomaly (-ΔT)")
        title = f"SST Anomaly & Standardized Episodes ({summary['event_count']} events)"
        ax.set_ylabel(f"{var_label.upper()} Anomaly [{units_str}]" if units_str else f"{var_label.upper()} Anomaly")
    elif mode == "hypoxia":
        ax.axhline(float(summary.get("threshold", 2.0)), color="#DC2626", linestyle="--", linewidth=1.3, label=f"Hypoxia threshold ({summary.get('threshold', 2.0)})")
        ax.fill_between(d_sub, v_sub, t_sub, where=(v_sub < t_sub) & np.isfinite(v_sub), color="#DC2626", alpha=0.3, label="Hypoxic episode")
        title = f"Dissolved Oxygen Hypoxia Diagnostics ({summary['event_count']} events)"
        ax.set_ylabel(f"{var_label.upper()} [{units_str}]" if units_str else var_label.upper())
    else:
        ax.plot(d_sub, t_sub, color="#DC2626", linestyle="--", linewidth=1.2, label="Threshold")
        exceed = v_sub < t_sub if summary.get("direction") == "below" else v_sub > t_sub
        ax.fill_between(d_sub, t_sub, v_sub, where=exceed & np.isfinite(v_sub), color="#DC2626", alpha=0.3)
        title = f"Ocean Anomaly Event Diagnostics ({summary['event_count']} events)"
        ax.set_ylabel(f"{var_label.upper()} [{units_str}]" if units_str else var_label.upper())

    ax.legend(loc="upper left", ncol=2, fontsize=8.5)
    fig.suptitle(title, x=0.125, y=0.985, ha="left", fontsize=12.0, fontweight="bold", color="#0F172A")
    fig.text(0.125, 0.935, subtitle_note, ha="left", fontsize=9.0, color="#475569")
    fig.subplots_adjust(top=0.86)
    fig.autofmt_xdate()
    return save_figure_pair(fig, run_dir, "events")


def render_taylor_diagram(models: dict[str, dict[str, Any]], run_dir: Path) -> tuple[Path, Path]:
    """Render a JPO-quality polar Taylor Diagram comparing std ratio, correlation, and cRMSE."""
    apply_editorial_style()
    has_neg = any(float(m["pearson_r"]) < 0.0 for m in models.values())
    fig = plt.figure(figsize=(8.6, 6.2))
    ax = fig.add_subplot(111, projection="polar")

    ax.set_thetamin(0)
    ax.set_thetamax(180 if has_neg else 90)

    r_ticks = [-0.8, -0.4, 0.0, 0.4, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99] if has_neg else [0.2, 0.4, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99]
    ax.set_thetagrids([np.rad2deg(np.arccos(r)) for r in r_ticks], labels=[f"{r:.2f}" for r in r_ticks])

    max_std = max([1.35] + [float(m["std_ratio"]) * 1.18 for m in models.values()])
    ax.set_rlim(0, max_std)

    theta_max = np.pi if has_neg else np.pi / 2
    rs, ts = np.meshgrid(np.linspace(0, max_std, 120), np.linspace(0, theta_max, 120))
    crmse_norm = np.sqrt(1.0 + rs ** 2 - 2.0 * rs * np.cos(ts))
    cs = ax.contour(ts, rs, crmse_norm, levels=[0.25, 0.5, 0.75, 1.0, 1.25], colors="#94A3B8", linestyles=":", linewidths=0.9)
    ax.clabel(cs, inline=True, fontsize=8, fmt="%.2f")

    # Reference observation star (clip_on=False so star is never sliced at theta=0 baseline)
    ax.plot(0.0, 1.0, marker="*", markersize=15, color="#0F172A", markeredgecolor="#FFFFFF", markeredgewidth=0.7, linestyle="None", label="Observation (Reference)", zorder=8, clip_on=False)

    palette = ["#0B4F6C", "#C85A32", "#0F766E", "#7C3AED", "#D97706"]
    markers = ["o", "s", "^", "D", "P"]
    for idx, (name, m) in enumerate(models.items()):
        r_val = float(np.clip(m["pearson_r"], -1.0, 1.0))
        theta = float(np.arccos(r_val))
        rad = float(m["std_ratio"])
        ax.plot(
            theta,
            rad,
            marker=markers[idx % len(markers)],
            markersize=9.5,
            color=palette[idx % len(palette)],
            markeredgecolor="#FFFFFF",
            markeredgewidth=0.7,
            linestyle="None",
            label=f"{name} (r={m['pearson_r']:.3f}, RMSE={m['rmse']:.3f})",
            zorder=7,
            clip_on=False,
        )

    ax.set_xlabel("Normalized Standard Deviation", labelpad=24)
    ax.text(np.deg2rad(45), max_std * 1.12, "Correlation (r)", rotation=-45, ha="center", va="center", fontsize=9.5, color="#334155")
    fig.suptitle("Normalized Polar Taylor Diagram", x=0.06, y=0.97, ha="left", fontsize=12.5, fontweight="bold", color="#0F172A")
    ax.legend(loc="upper left", bbox_to_anchor=(1.06, 0.98), fontsize=8.5, frameon=True)
    fig.subplots_adjust(left=0.08, right=0.66, top=0.88, bottom=0.18)
    return save_figure_pair(fig, run_dir, "taylor_diagram")
