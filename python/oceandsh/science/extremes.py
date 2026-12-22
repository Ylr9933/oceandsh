"""Ocean extreme events: Hobday (2016/2018) Marine Heatwaves/Cold Spells, Hypoxia, and SST anomalies."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any
import numpy as np
import pandas as pd

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path
from ..data.inspect import LAT_ALIASES, TIME_ALIASES, find_coord_name
from ..plotting.style import weighted_spatial_mean


def _circular_moving_mean(arr: np.ndarray, half_win: int) -> np.ndarray:
    n = len(arr)
    padded = np.concatenate([arr[-half_win:], arr, arr[:half_win]])
    kernel = np.ones(2 * half_win + 1, dtype=float) / (2 * half_win + 1)
    return np.convolve(padded, kernel, mode="valid")[:n]


def _hobday_climatology(
    dates: pd.DatetimeIndex,
    values: np.ndarray,
    baseline_start: str | None,
    baseline_end: str | None,
    pct: float,
) -> tuple[np.ndarray, np.ndarray, float, list[str]]:
    warnings: list[str] = []
    if bool(baseline_start) != bool(baseline_end):
        raise ValueError("Specify both baseline dates.")
    if baseline_start and baseline_end:
        b_mask = (dates >= pd.Timestamp(baseline_start)) & (dates <= pd.Timestamp(baseline_end))
    else:
        b_mask = np.ones(len(dates), dtype=bool)

    b_dates = dates[b_mask]
    b_vals = values[b_mask]
    if not np.isfinite(b_vals).any():
        raise ValueError("No finite samples in the requested baseline.")
    span_years = (b_dates.max() - b_dates.min()).days / 365.25 if len(b_dates) else 0.0
    if span_years < 30.0:
        warnings.append(
            f"Baseline covers {span_years:.1f} years (< 30 years recommended by Hobday et al., 2016); "
            "treat threshold percentiles as short-baseline diagnostics rather than a full 30-year climatology."
        )

    def seasonal_day(index):
        # Align March-December by month and day in leap and ordinary years.
        return index.day_of_year.to_numpy() - (index.is_leap_year & (index.month > 2)).astype(int)

    leap = (b_dates.month == 2) & (b_dates.day == 29)
    doy = seasonal_day(b_dates)[~leap]
    b_vals = b_vals[~leap]
    clim_365 = np.zeros(365, dtype=float)
    thresh_365 = np.zeros(365, dtype=float)
    for d in range(1, 366):
        diff = np.abs(doy - d)
        circ_dist = np.minimum(diff, 365 - diff)
        win_vals = b_vals[(circ_dist <= 5) & np.isfinite(b_vals)]
        if win_vals.size == 0:
            raise ValueError("Baseline lacks seasonal coverage. Provide a full year or use anomaly mode.")
        clim_365[d - 1] = float(np.mean(win_vals))
        thresh_365[d - 1] = float(np.percentile(win_vals, pct))

    clim_smooth = _circular_moving_mean(clim_365, 15)
    thresh_smooth = _circular_moving_mean(thresh_365, 15)

    all_doy = seasonal_day(dates)
    clim_series = clim_smooth[all_doy - 1]
    thresh_series = thresh_smooth[all_doy - 1]
    feb29 = (dates.month == 2) & (dates.day == 29)
    clim_series[feb29] = clim_smooth[58:60].mean()
    thresh_series[feb29] = thresh_smooth[58:60].mean()
    return clim_series, thresh_series, span_years, warnings


def _extract_contiguous_runs(exceed: np.ndarray, min_len: int, max_gap: int) -> list[tuple[int, int]]:
    # Qualify continuous events first. Two isolated short spikes are not an event.
    if min_len < 1 or max_gap < 0:
        raise ValueError("min_duration must be positive and max_gap non-negative.")
    edges = np.flatnonzero(np.diff(np.r_[False, exceed, False]))
    runs: list[tuple[int, int]] = []
    for start, stop in edges.reshape(-1, 2).tolist():
        if stop - start < min_len:
            continue
        if runs and start - runs[-1][1] - 1 <= max_gap:
            runs[-1] = (runs[-1][0], stop - 1)
        else:
            runs.append((start, stop - 1))
    return runs


def _mhw_category(max_anom: float, thresh_diff: float) -> str:
    if thresh_diff <= 1e-9:
        return "I Moderate"
    ratio = max_anom / thresh_diff
    if ratio >= 4.0:
        return "IV Extreme"
    if ratio >= 3.0:
        return "III Severe"
    if ratio >= 2.0:
        return "II Strong"
    return "I Moderate"


def detect_extremes(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Detect Marine Heatwaves, Marine Cold Spells, Hypoxia episodes, or SST anomaly events."""
    path = resolve_input_path(params["path"], cwd=cwd)
    mode = str(params.get("mode") or "mhw").strip().lower()
    var_name = str(params.get("variable") or ("o2" if mode == "hypoxia" else "sst")).strip()
    if mode not in {"mhw", "mcs", "hypoxia", "sst_anomaly", "anomaly", "threshold"}:
        raise ValueError(f"Unknown event mode: {mode}")
    min_duration = int(params.get("min_duration", 5 if mode in {"mhw", "mcs"} else 3))
    max_gap = int(params.get("max_gap", 2))
    if min_duration < 1 or max_gap < 0:
        raise ValueError("min_duration must be positive and max_gap non-negative.")
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

    ds = open_netcdf_dataset(path)
    try:
        if var_name not in ds.data_vars:
            raise ValueError(f"Variable '{var_name}' not found in {path.name}.")
        da = ds[var_name]
        units_attr = da.attrs.get("units")
        lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
        time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
        if not time_name or time_name not in da.dims or time_name not in da.coords:
            raise ValueError("Daily events require an explicit time coordinate on the selected variable.")
        units = str(units_attr or "").lower().replace(" ", "").replace("^", "")
        if mode == "hypoxia" and units not in {"mg/l", "mgl-1", "mgl⁻¹"}:
            raise ValueError("Hypoxia requires oxygen in mg/L. Convert concentrations before detection.")
        if mode in {"mhw", "mcs", "sst_anomaly", "anomaly"} and units not in {
            "degree_celsius", "degrees_celsius", "degrees_c", "degree_c", "celsius", "degc", "°c", "k", "kelvin", "c"
        }:
            raise ValueError("Temperature diagnostics require Celsius or Kelvin units.")
        if da.ndim > 1:
            spatial_dims = [d for d in da.dims if d != time_name]
            if any(d.lower() in {"z", "depth", "lev", "level", "deptht", "zlev"} and da.sizes[d] > 1 for d in spatial_dims):
                raise ValueError("Select a single depth before detecting events.")
            da, is_weighted = weighted_spatial_mean(da, lat_name, spatial_dims)
            warnings.append(
                f"Spatially averaged {spatial_dims} with {'cos(lat) area weights' if is_weighted else 'equal weights'} to obtain a 1D time series."
            )

        dates = pd.to_datetime([str(v)[:10] for v in da[time_name].values])
        if dates.hasnans or len(dates) < 2 or not np.all(np.diff(dates.values) == np.timedelta64(1, "D")):
            raise ValueError("Events require consecutive daily observations. Check duplicates, gaps and frequency.")
        vals = np.asarray(da.values, dtype=float)
        if not np.isfinite(vals).any():
            raise ValueError("No finite values for event detection.")
        if mode in {"mhw", "mcs"}:
            pct = float(params.get("percentile") or (90.0 if mode == "mhw" else 10.0))
            clim, thresh, span_years, w = _hobday_climatology(
                dates, vals, params.get("baseline_start"), params.get("baseline_end"), pct
            )
            warnings.extend(w)
            exceed = (vals > thresh) if mode == "mhw" else (vals < thresh)
            exceed = exceed & np.isfinite(vals)
            runs = _extract_contiguous_runs(exceed, min_duration, max_gap)

            events: list[dict[str, Any]] = []
            cat_counts = {"I Moderate": 0, "II Strong": 0, "III Severe": 0, "IV Extreme": 0}
            for s_idx, e_idx in runs:
                seg_anom = (vals[s_idx : e_idx + 1] - clim[s_idx : e_idx + 1]) * (1.0 if mode == "mhw" else -1.0)
                seg_tdiff = (thresh[s_idx : e_idx + 1] - clim[s_idx : e_idx + 1]) * (1.0 if mode == "mhw" else -1.0)
                peak_rel = int(np.nanargmax(seg_anom))
                peak_idx = s_idx + peak_rel
                i_max = float(seg_anom[peak_rel])
                i_mean = float(np.nanmean(seg_anom))
                i_cum = float(np.nansum(seg_anom))
                dur = int(e_idx - s_idx + 1)
                cat = _mhw_category(i_max, float(seg_tdiff[peak_rel]))
                cat_counts[cat] += 1
                events.append({
                    "start": dates[s_idx].strftime("%Y-%m-%d"),
                    "end": dates[e_idx].strftime("%Y-%m-%d"),
                    "peak_date": dates[peak_idx].strftime("%Y-%m-%d"),
                    "duration_days": dur,
                    "intensity_max_c": round(i_max, 3),
                    "intensity_mean_c": round(i_mean, 3),
                    "intensity_cumulative_c_days": round(i_cum, 2),
                    "rate_onset": round(i_max / max(peak_rel, 1), 3),
                    "rate_decline": round(i_max / max(dur - 1 - peak_rel, 1), 3),
                    "category": cat,
                })

            summary = {
                "mode": mode,
                "variable": var_name,
                "units": units_attr,
                "baseline_years": round(span_years, 2),
                "baseline_start_used": str(params.get("baseline_start") or dates[0].strftime("%Y-%m-%d")),
                "baseline_end_used": str(params.get("baseline_end") or dates[-1].strftime("%Y-%m-%d")),
                "percentile": pct,
                "event_count": len(events),
                "max_duration_days": max((e["duration_days"] for e in events), default=0),
                "total_event_days": sum(e["duration_days"] for e in events),
                "max_intensity_c": max((e["intensity_max_c"] for e in events), default=0.0),
                "categories": cat_counts,
                "events": list(reversed(events))[:20],
            }
        elif mode == "hypoxia":
            thresh_val = float(params.get("threshold", 2.0))
            direction = str(params.get("direction") or "below").lower()
            if direction != "below":
                raise ValueError("Hypoxia uses a lower limit. Use threshold mode for high concentrations.")
            clim = np.full_like(vals, float(np.nanmean(vals)))
            thresh = np.full_like(vals, thresh_val)
            exceed = (vals < thresh_val) if direction == "below" else (vals > thresh_val)
            exceed = exceed & np.isfinite(vals)
            runs = _extract_contiguous_runs(exceed, min_duration, max_gap)
            events = []
            for s_idx, e_idx in runs:
                seg = vals[s_idx : e_idx + 1]
                min_v = float(np.nanmin(seg))
                sev = "Anoxic (<0.1)" if min_v < 0.1 else ("Severe Hypoxia (<0.5)" if min_v < 0.5 else "Hypoxia (<2.0)" if min_v < 2.0 else "Below custom threshold")
                events.append({
                    "start": dates[s_idx].strftime("%Y-%m-%d"),
                    "end": dates[e_idx].strftime("%Y-%m-%d"),
                    "duration_days": int(e_idx - s_idx + 1),
                    "min_value": round(min_v, 3),
                    "mean_value": round(float(np.nanmean(seg)), 3),
                    "severity": sev,
                })
            summary = {
                "mode": "hypoxia",
                "units": units_attr,
                "variable": var_name,
                "threshold": thresh_val,
                "direction": direction,
                "event_count": len(events),
                "max_duration_days": max((e["duration_days"] for e in events), default=0),
                "total_event_days": sum(e["duration_days"] for e in events),
                "min_observed": round(float(np.nanmin(vals)), 3),
                "events": events[:20],
            }
        elif mode in {"sst_anomaly", "anomaly"}:
            threshold_sigma = float(params.get("threshold_sigma", params.get("threshold", 1.5)))
            if not np.isfinite(threshold_sigma) or threshold_sigma <= 0:
                raise ValueError("threshold_sigma must be positive.")
            finite_vals = vals[np.isfinite(vals)]
            if finite_vals.size == 0:
                raise ValueError(f"Variable '{var_name}' contains no finite values.")
            span_days = (dates.max() - dates.min()).days if len(dates) else 0
            if span_days >= 365:
                clim, _thresh, span_years, w = _hobday_climatology(
                    dates, vals, params.get("baseline_start"), params.get("baseline_end"), 90.0
                )
                warnings.extend(w)
            else:
                clim = np.full_like(vals, float(np.nanmean(finite_vals)))
                span_years = round(span_days / 365.25, 2)
                warnings.append("Baseline shorter than 1 year; computing anomaly relative to record mean.")

            anom = vals - clim
            finite_anom = anom[np.isfinite(anom)]
            std_anom = float(np.std(finite_anom)) if finite_anom.size else 0.0
            if std_anom <= 1e-9:
                std_anom = 1e-6
            z_score = anom / std_anom
            thresh = np.full_like(anom, threshold_sigma * std_anom)

            warm_runs = _extract_contiguous_runs((z_score >= threshold_sigma) & np.isfinite(anom), max(1, min_duration if "min_duration" in params else 3), max_gap)
            cold_runs = _extract_contiguous_runs((z_score <= -threshold_sigma) & np.isfinite(anom), max(1, min_duration if "min_duration" in params else 3), max_gap)
            events = []
            for polarity, polarity_runs in (("warm", warm_runs), ("cold", cold_runs)):
                for s_idx, e_idx in polarity_runs:
                    seg_a = anom[s_idx : e_idx + 1]
                    seg_z = z_score[s_idx : e_idx + 1]
                    peak_rel = int(np.nanargmax(seg_a) if polarity == "warm" else np.nanargmin(seg_a))
                    peak_a = float(seg_a[peak_rel])
                    peak_z = float(seg_z[peak_rel])
                    sev = (
                        f"Strong {'Warm' if polarity == 'warm' else 'Cold'} ({peak_z:+.2f}σ)"
                        if abs(peak_z) >= threshold_sigma + 1.0
                        else f"Moderate {'Warm' if polarity == 'warm' else 'Cold'} ({peak_z:+.2f}σ)"
                    )
                    events.append({
                        "start": dates[s_idx].strftime("%Y-%m-%d"),
                        "end": dates[e_idx].strftime("%Y-%m-%d"),
                        "duration_days": int(e_idx - s_idx + 1),
                        "polarity": polarity,
                        "peak_anomaly_c": round(peak_a, 3),
                        "peak_z": round(peak_z, 2),
                        "severity": sev,
                    })
            events.sort(key=lambda e: e["start"], reverse=True)
            vals = anom
            summary = {
                "mode": "sst_anomaly",
                "variable": var_name,
                "units": units_attr,
                "baseline_years": round(span_years, 2),
                "baseline_start_used": str(params.get("baseline_start") or dates[0].strftime("%Y-%m-%d")),
                "baseline_end_used": str(params.get("baseline_end") or dates[-1].strftime("%Y-%m-%d")),
                "threshold_sigma": threshold_sigma,
                "sigma_c": round(std_anom, 3),
                "event_count": len(events),
                "warm_event_count": len(warm_runs),
                "cold_event_count": len(cold_runs),
                "max_duration_days": max((e["duration_days"] for e in events), default=0),
                "total_event_days": sum(e["duration_days"] for e in events),
                "mean_anomaly_c": round(float(np.mean(finite_anom)), 3) if finite_anom.size else 0.0,
                "max_intensity_c": round(max((abs(e["peak_anomaly_c"]) for e in events), default=float(np.max(np.abs(finite_anom)))), 3),
                "max_warm_anomaly_c": round(float(np.max(finite_anom)), 3) if finite_anom.size else 0.0,
                "max_cold_anomaly_c": round(float(np.min(finite_anom)), 3) if finite_anom.size else 0.0,
                "events": events[:20],
            }
        else:
            # Fixed threshold or anomaly index
            thresh_val = float(params.get("threshold", float(np.nanmean(vals)) + 1.0))
            direction = params.get("direction", "above")
            if direction not in {"below", "above"}:
                raise ValueError("Specify above or below for threshold direction.")
            clim = np.full_like(vals, float(np.nanmean(vals)))
            thresh = np.full_like(vals, thresh_val)
            exceed = (vals < thresh_val if direction == "below" else vals > thresh_val) & np.isfinite(vals)
            runs = _extract_contiguous_runs(exceed, min_duration, max_gap)
            events = [
                {
                    "start": dates[s].strftime("%Y-%m-%d"),
                    "end": dates[e].strftime("%Y-%m-%d"),
                    "duration_days": int(e - s + 1),
                    "peak_value": round(float((np.nanmin if direction == "below" else np.nanmax)(vals[s : e + 1])), 3),
                }
                for s, e in runs
            ]
            summary = {
                "mode": mode,
                "variable": var_name,
                "threshold": thresh_val,
                "direction": direction,
                "units": units_attr,
                "event_count": len(events),
                "max_duration_days": max((e["duration_days"] for e in events), default=0),
                "total_event_days": sum(e["duration_days"] for e in events),
                "events": events[:20],
            }
        # Annotate full record span vs displayed figure window (diagnostics.py plots final 730 days)
        record_start = dates[0].strftime("%Y-%m-%d")
        record_end = dates[-1].strftime("%Y-%m-%d")
        win_start_dt = dates[-730] if len(dates) > 730 else dates[0]
        win_start = win_start_dt.strftime("%Y-%m-%d")
        win_end = record_end
        win_events = [
            e for e in events
            if str(e.get("end", "")) >= win_start and str(e.get("start", "")) <= win_end
        ]
        summary["record_start"] = record_start
        summary["record_end"] = record_end
        summary["record_days"] = int(len(dates))
        summary["plot_window_start"] = win_start
        summary["plot_window_end"] = win_end
        summary["plot_window_event_count"] = len(win_events)
    finally:
        ds.close()

    outputs: list[Path] = []
    artifacts: dict[str, str] = {}
    if params.get("plot", True):
        from ..plotting.diagnostics import render_events_figure

        fig_png, fig_pdf = render_events_figure(dates, vals, clim, thresh, summary, run_dir)
        outputs.extend([fig_png, fig_pdf])
        artifacts = {"figure_png": str(fig_png.resolve()), "figure_pdf": str(fig_pdf.resolve())}

    manifest = write_manifest(
        run_dir,
        "events",
        params,
        inputs=[path],
        outputs=outputs,
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "events",
        "status": "ok",
        "summary": summary,
        "artifacts": artifacts,
        "warnings": warnings,
        "manifest": manifest,
    }
