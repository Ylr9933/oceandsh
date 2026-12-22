"""Spatial maps, geostrophic currents, vertical sections, time series, and Leaflet raster overlays."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import matplotlib.pyplot as plt
import numpy as np

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path
from ..data.inspect import LAT_ALIASES, LON_ALIASES, TIME_ALIASES, classify_vertical_coordinate, find_coord_name
from .coastlines import draw_land_mask
from .style import apply_editorial_style, apply_geo_ticks, cmap_key, format_units, is_diverging_cmap, pick_cmap, save_figure_pair, weighted_spatial_mean


def _select_slice(da, time_index: int = 0, depth_index: int = 0, time_name: str | None = None, vert_name: str | None = None):
    notes: list[str] = []
    if time_name and time_name in da.dims:
        if not 0 <= time_index < da.sizes[time_name]:
            raise ValueError(f"Time index {time_index} out of range.")
        t_idx = time_index
        t_val = str(da[time_name].values[t_idx])[:19]
        da = da.isel({time_name: t_idx})
        notes.append(f"Time: {t_val}")
    if vert_name and vert_name in da.dims:
        if not 0 <= depth_index < da.sizes[vert_name]:
            raise ValueError(f"Depth index {depth_index} out of range.")
        z_idx = depth_index
        z_val = float(da[vert_name].values[z_idx])
        units = da[vert_name].attrs.get("units", "")
        da = da.isel({vert_name: z_idx})
        notes.append(f"{vert_name}: {z_val:g} {units}")
    return da, notes


def _set_header(fig: plt.Figure, ax, title: str, notes: list[str]) -> None:
    """Place a bold title and non-overlapping subtitle cleanly above the plot axes."""
    ax.set_title("")
    fig.suptitle(title, x=0.125, y=0.985, ha="left", fontsize=12.5, fontweight="bold", color="#0F172A")
    if notes:
        fig.text(0.125, 0.935, " | ".join(notes), ha="left", fontsize=9.2, color="#475569")
        fig.subplots_adjust(top=0.87)
    else:
        fig.subplots_adjust(top=0.90)


def _robust_limits(arr: np.ndarray) -> tuple[float, float, np.ndarray]:
    """Compute outlier-resilient color limits so single-cell QARTOD spikes never crush ocean gradients."""
    valid = arr[np.isfinite(arr)]
    if valid.size < 12:
        lo, hi = (float(np.min(valid)), float(np.max(valid))) if valid.size else (0.0, 1.0)
        return lo, hi, np.zeros(arr.shape, dtype=bool)
    p1, p5, p95, p99 = np.percentile(valid, [1.0, 5.0, 95.0, 99.0])
    iqr_span = max(float(p95 - p5), 1e-6)
    core_span = max(float(p99 - p1), 1e-6)
    vmin, vmax = float(np.min(valid)), float(np.max(valid))
    if vmax - p99 > 1.2 * core_span or p1 - vmin > 1.2 * core_span or vmax - vmin > 3.5 * iqr_span:
        pad = 0.05 * core_span
        lo, hi = float(p1 - pad), float(p99 + pad)
        out_mask = np.isfinite(arr) & ((arr < lo) | (arr > hi))
        return lo, hi, out_mask
    return vmin, vmax, np.zeros(arr.shape, dtype=bool)


def _export_map_overlay(lons: np.ndarray, lats: np.ndarray, arr: np.ndarray, cmap, vmin: float, vmax: float, run_dir: Path) -> Path:
    """Render a transparent Web-Mercator-projected PNG overlay aligned with Leaflet bounds."""
    lats_clipped = np.clip(lats, -85.0, 85.0)
    y_merc = np.log(np.tan(np.pi / 4.0 + np.deg2rad(lats_clipped) / 2.0))
    lon_span_rad = max(np.deg2rad(float(np.max(lons) - np.min(lons))), 1e-4)
    y_span = max(float(np.max(y_merc) - np.min(y_merc)), 1e-4)
    fig_w = 6.4
    fig_h = float(np.clip(fig_w * (y_span / lon_span_rad), 2.0, 12.0))

    fig = plt.figure(figsize=(fig_w, fig_h), frameon=False)
    ax = fig.add_axes([0.0, 0.0, 1.0, 1.0])
    ax.set_axis_off()
    ax.patch.set_alpha(0.0)
    fig.patch.set_alpha(0.0)
    ax.pcolormesh(lons, y_merc, arr, shading="auto", cmap=cmap, vmin=vmin, vmax=vmax)
    ax.set_xlim(float(np.min(lons)), float(np.max(lons)))
    ax.set_ylim(float(np.min(y_merc)), float(np.max(y_merc)))
    out_path = run_dir / "overlay.png"
    fig.savefig(out_path, transparent=True, dpi=180, pad_inches=0)
    plt.close(fig)
    return out_path


def _resolve_color_limits(
    arr: np.ndarray,
    params: dict[str, Any],
    default_mode: str = "robust",
) -> tuple[float, float, np.ndarray, str]:
    """Resolve color scale limits according to scale_mode ('robust' | 'full' | 'manual')."""
    mode = str(params.get("scale_mode") or default_mode).strip().lower()
    if mode not in {"robust", "full", "manual"}:
        mode = "robust"
    valid = arr[np.isfinite(arr)]
    data_lo, data_hi = (float(np.min(valid)), float(np.max(valid))) if valid.size else (0.0, 1.0)
    if mode == "manual":
        raw_lo = params.get("vmin")
        raw_hi = params.get("vmax")
        lo = float(raw_lo) if raw_lo is not None and str(raw_lo).strip() != "" else data_lo
        hi = float(raw_hi) if raw_hi is not None and str(raw_hi).strip() != "" else data_hi
        if not (np.isfinite(lo) and np.isfinite(hi)) or lo >= hi:
            raise ValueError("Manual color scale requires finite vmin < vmax.")
        return lo, hi, np.zeros(arr.shape, dtype=bool), "manual"
    if mode == "full":
        if data_lo >= data_hi:
            data_hi = data_lo + 1e-6
        return data_lo, data_hi, np.zeros(arr.shape, dtype=bool), "full"
    lo, hi, out_mask = _robust_limits(arr)
    return lo, hi, out_mask, "robust"


def render_ocean_plot(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Render publication-grade spatial map, currents quiver field, vertical section, or time series."""
    apply_editorial_style()
    path = resolve_input_path(params["path"], cwd=cwd)
    kind = str(params.get("kind") or "map").strip().lower()
    var_name = str(params.get("variable") or "sst").strip()
    if kind not in {"map", "currents", "section", "timeseries"}:
        raise ValueError(f"Unsupported plot kind: {kind}")
    cmap_name = params.get("cmap")
    time_idx = int(params.get("time_index") or 0)
    depth_idx = int(params.get("depth_index") or 0)
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []
    overlay_path: Path | None = None
    overlay_meta: dict[str, Any] | None = None
    spatial_bounds: dict[str, float] | None = None
    bg_used: str | None = None
    color_limits: list[float] | None = None
    scale_mode_used: str | None = None

    ds = open_netcdf_dataset(path)
    try:
        lat_name = find_coord_name(ds, LAT_ALIASES, {"latitude"})
        lon_name = find_coord_name(ds, LON_ALIASES, {"longitude"})
        time_name = find_coord_name(ds, TIME_ALIASES, {"time"})
        vert = classify_vertical_coordinate(ds)
        vert_name = vert.get("name")
        if vert.get("warning"):
            warnings.append(vert["warning"])

        if kind == "currents":
            u_var = str(params.get("u_var") or "u").strip()
            v_var = str(params.get("v_var") or "v").strip()
            if u_var not in ds.data_vars or v_var not in ds.data_vars:
                raise ValueError(f"Current velocity variables '{u_var}' and '{v_var}' not found.")
            if not (lat_name and lon_name):
                raise ValueError("Current plot requires recognizable latitude and longitude coordinates.")

            if u_var == v_var or set(ds[u_var].dims) != set(ds[v_var].dims):
                raise ValueError("Select distinct current components on the same grid.")
            u_unit = format_units(ds[u_var].attrs.get("units"))
            if u_unit != format_units(ds[v_var].attrs.get("units")):
                raise ValueError("Current components must have matching units.")
            if params.get("bg_var") and params["bg_var"] not in ds.data_vars:
                raise ValueError("Unknown background variable.")
            var_name = f"{u_var}, {v_var}"
            u_da, notes = _select_slice(ds[u_var], time_idx, depth_idx, time_name, vert_name)
            v_da, _ = _select_slice(ds[v_var], time_idx, depth_idx, time_name, vert_name)
            u_arr = np.asarray(u_da.transpose(lat_name, lon_name).values, dtype=float)
            v_arr = np.asarray(v_da.transpose(lat_name, lon_name).values, dtype=float)
            lons = np.asarray(ds[lon_name].values, dtype=float)
            lats = np.asarray(ds[lat_name].values, dtype=float)
            speed = np.hypot(u_arr, v_arr)

            bg_var = str(params.get("bg_var") or "").strip()
            fig, ax = plt.subplots(figsize=(8.6, 5.8))
            if bg_var and bg_var in ds.data_vars:
                bg_used = bg_var
                bg_da, _ = _select_slice(ds[bg_var], time_idx, depth_idx, time_name, vert_name)
                bg_arr = np.asarray(bg_da.transpose(lat_name, lon_name).values, dtype=float)
                cmap = pick_cmap(bg_var, cmap_name)
                lo, hi, _, scale_mode_used = _resolve_color_limits(bg_arr, params)
                if scale_mode_used != "manual" and is_diverging_cmap(cmap) and lo < 0.0 < hi:
                    bound = max(abs(lo), abs(hi))
                    lo, hi = -bound, bound
                color_limits = [round(float(lo), 4), round(float(hi), 4)]
                mesh = ax.pcolormesh(lons, lats, bg_arr, shading="auto", cmap=cmap, vmin=lo, vmax=hi, zorder=1)
                units = format_units(ds[bg_var].attrs.get("units"))
                cb_label = f"{bg_var} [{units}]" if units else bg_var
                title = f"{ds[bg_var].attrs.get('long_name') or bg_var} & Currents"
                overlay_path = _export_map_overlay(lons, lats, bg_arr, cmap, lo, hi, run_dir)
                overlay_meta = {
                    "variable": bg_var,
                    "units": units,
                    "vmin": round(float(lo), 4),
                    "vmax": round(float(hi), 4),
                    "cmap": cmap_key(bg_var, cmap_name),
                }
            else:
                cmap = pick_cmap("speed", cmap_name)
                raw_mode = str(params.get("scale_mode") or "robust").strip().lower()
                if raw_mode in {"manual", "full"}:
                    lo, hi, _, scale_mode_used = _resolve_color_limits(speed, params)
                else:
                    lo, hi = 0.0, max(0.2, float(np.nanpercentile(speed[np.isfinite(speed)], 98)) if np.any(np.isfinite(speed)) else 1.0)
                    scale_mode_used = "robust"
                color_limits = [round(float(lo), 4), round(float(hi), 4)]
                mesh = ax.pcolormesh(lons, lats, speed, shading="auto", cmap=cmap, vmin=lo, vmax=hi, zorder=1)
                cb_label = f"Current Speed [{u_unit}]"
                title = "Ocean Current Velocity"
                overlay_path = _export_map_overlay(lons, lats, speed, cmap, lo, hi, run_dir)
                overlay_meta = {
                    "variable": "speed",
                    "units": u_unit,
                    "vmin": round(float(lo), 4),
                    "vmax": round(float(hi), 4),
                    "cmap": cmap_key("speed", cmap_name),
                }

            draw_land_mask(ax, float(np.min(lons)), float(np.max(lons)), float(np.min(lats)), float(np.max(lats)))
            ax.set_xlim(float(np.min(lons)), float(np.max(lons)))
            ax.set_ylim(float(np.min(lats)), float(np.max(lats)))

            cbar = fig.colorbar(mesh, ax=ax, pad=0.025, extend="both", shrink=0.92)
            cbar.set_label(cb_label)

            raw_qstep = params.get("quiver_step")
            if raw_qstep is not None and str(raw_qstep).strip() != "":
                q_step = max(1, int(raw_qstep))
                step_x = q_step
                step_y = q_step
            else:
                step_x = max(1, len(lons) // 18)
                step_y = max(1, len(lats) // 18)
            ref_speed = round(float(np.nanpercentile(speed[np.isfinite(speed)], 90)), 2) if np.any(np.isfinite(speed)) else 0.5
            ref_speed = max(ref_speed, 0.1)
            q = ax.quiver(
                lons[::step_x],
                lats[::step_y],
                u_arr[::step_y, ::step_x],
                v_arr[::step_y, ::step_x],
                color="#0F172A",
                alpha=0.9,
                scale_units="inches",
                scale=ref_speed * 5.2,
                width=0.004,
                headwidth=4.0,
                headlength=4.8,
                zorder=4,
            )
            ax.quiverkey(q, 0.87, 1.025, ref_speed, f"{ref_speed:.2f} {u_unit}", labelpos="E", coordinates="axes")

            apply_geo_ticks(ax, float(np.mean(lats)))
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            _set_header(fig, ax, title, notes)
            spatial_bounds = {
                "west": round(float(np.min(lons)), 4),
                "south": round(float(np.min(lats)), 4),
                "east": round(float(np.max(lons)), 4),
                "north": round(float(np.max(lats)), 4),
            }
            stem = "currents"

        elif kind == "section":
            if var_name not in ds.data_vars:
                raise ValueError(f"Variable '{var_name}' not found.")
            if not vert_name:
                raise ValueError("Section plot requires a recognizable vertical coordinate (depth or pressure).")
            da, notes = _select_slice(ds[var_name], time_idx, 0, time_name, None)
            horiz = str(params.get("axis") or (lon_name if lon_name in da.dims else lat_name) or "")
            other = lat_name if horiz == lon_name else lon_name
            if other and other in da.dims:
                slice_idx = int(params.get("slice_index") if params.get("slice_index") is not None else da.sizes[other] // 2)
                slice_idx = min(max(0, slice_idx), da.sizes[other] - 1)
                notes.append(f"{other}: {float(da[other].values[slice_idx]):.2f}\u00b0")
                da = da.isel({other: slice_idx})
            if da.ndim != 2 or horiz not in da.dims or vert_name not in da.dims:
                raise ValueError(f"Section requires a 2D ({vert_name}, {horiz}) slice; got dims {da.dims}.")
            arr = np.asarray(da.transpose(vert_name, horiz).values, dtype=float)
            x_vals = np.asarray(da[horiz].values, dtype=float)
            z_vals = np.asarray(da[vert_name].values, dtype=float)

            fig, ax = plt.subplots(figsize=(8.6, 5.2))
            cmap = pick_cmap(var_name, cmap_name)
            lo, hi, _, scale_mode_used = _resolve_color_limits(arr, params, default_mode="full")
            if scale_mode_used != "manual" and is_diverging_cmap(cmap) and lo < 0.0 < hi:
                bound = max(abs(lo), abs(hi))
                lo, hi = -bound, bound
            color_limits = [round(float(lo), 4), round(float(hi), 4)]
            levels = np.linspace(lo, hi, 21) if (scale_mode_used in {"manual", "full"} and hi > lo) else 20
            cf = ax.contourf(x_vals, z_vals, arr, levels=levels, cmap=cmap, extend="both")
            cs = ax.contour(x_vals, z_vals, arr, levels=8, colors="#1E293B", linewidths=0.55, alpha=0.55)
            ax.clabel(cs, inline=True, fontsize=7.5, fmt="%.1f")
            if vert.get("positive") != "up":
                ax.invert_yaxis()
            cbar = fig.colorbar(cf, ax=ax, pad=0.025)
            units = format_units(ds[var_name].attrs.get("units"))
            cbar.set_label(f"{var_name} [{units}]" if units else var_name)
            if horiz == lon_name:
                ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda x, _: f"{x:.1f}\u00b0E" if x >= 0 else f"{abs(x):.1f}\u00b0W"))
                ax.set_xlabel("Longitude")
            elif horiz == lat_name:
                ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda y, _: f"{y:.1f}\u00b0N" if y >= 0 else f"{abs(y):.1f}\u00b0S"))
                ax.set_xlabel("Latitude")
            else:
                ax.set_xlabel(horiz)
            ax.set_ylabel(f"{vert_name} [{vert.get('units') or 'm'}]".strip())
            _set_header(fig, ax, f"Vertical Section: {ds[var_name].attrs.get('long_name') or var_name}", notes)
            stem = "section"

        elif kind == "timeseries":
            if var_name not in ds.data_vars:
                raise ValueError(f"Variable '{var_name}' not found.")
            da = ds[var_name]
            if not time_name or time_name not in da.dims:
                raise ValueError("Time series requires a time dimension on the selected variable.")
            notes: list[str] = []
            if vert_name and vert_name in da.dims and int(da.sizes.get(vert_name, 0)) > 1:
                da, d_notes = _select_slice(da, 0, depth_idx, None, vert_name)
                notes.extend(d_notes)
            if da.ndim > 1 and time_name and time_name in da.dims:
                spatial = [d for d in da.dims if d != time_name]
                da, weighted = weighted_spatial_mean(da, lat_name, spatial)
                notes.append("Area-weighted cos(lat) mean" if weighted else f"Mean over {', '.join(spatial)}")
                warnings.append(f"Collapsed {spatial} using {'cos(lat) area weights' if weighted else 'equal weights'} to render 1D time series.")
            x_vals = np.arange(da.size)
            if time_name and time_name in da.coords:
                x_labels = [str(v)[:10] for v in da[time_name].values]
            else:
                x_labels = [str(i) for i in x_vals]
            y_vals = np.asarray(da.values, dtype=float)
            fig, ax = plt.subplots(figsize=(8.8, 4.4))
            ax.plot(x_vals, y_vals, color="#0B4F6C", linewidth=1.7, marker="o" if y_vals.size <= 15 else None, markersize=4, label=var_name)
            if y_vals.size >= 15:
                win = max(5, min(31, y_vals.size // 10))
                # Do not pad boundary windows with zero or invent values in data gaps.
                import pandas as pd
                smooth = pd.Series(y_vals).rolling(win, center=True, min_periods=win).mean().to_numpy()
                ax.plot(x_vals, smooth, color="#C85A32", linewidth=1.8, linestyle="--", label=f"{win}-step mean")
            tick_step = max(1, len(x_vals) // 8)
            ax.set_xticks(x_vals[::tick_step])
            ax.set_xticklabels(x_labels[::tick_step], rotation=20, ha="right")
            units = format_units(ds[var_name].attrs.get("units"))
            ax.set_ylabel(f"{var_name} [{units}]" if units else var_name)
            ax.legend(loc="upper right")
            _set_header(fig, ax, f"Time Series: {ds[var_name].attrs.get('long_name') or var_name}", notes)
            stem = "timeseries"

        else:
            if not params.get("variable") and var_name not in ds.data_vars:
                var_name = next((v for v in ds.data_vars if not v.upper().endswith("_QC")), var_name)
            if var_name not in ds.data_vars:
                raise ValueError(f"Variable '{var_name}' not found.")
            if not (lat_name and lon_name):
                raise ValueError("Spatial map requires recognizable latitude and longitude coordinates.")

            da, notes = _select_slice(ds[var_name], time_idx, depth_idx, time_name, vert_name)
            if lat_name not in da.dims or lon_name not in da.dims:
                raise ValueError(f"Variable '{var_name}' lacks 2D ({lat_name}, {lon_name}) dimensions.")
            arr = np.asarray(da.transpose(lat_name, lon_name).values, dtype=float)
            lons = np.asarray(ds[lon_name].values, dtype=float)
            lats = np.asarray(ds[lat_name].values, dtype=float)

            lo, hi, out_mask, scale_mode_used = _resolve_color_limits(arr, params)
            n_clipped = int(np.sum(out_mask))
            if n_clipped > 0:
                notes.append(f"{n_clipped} extreme outlier(s) clipped & flagged (\u25b3)")
                warnings.append(f"Display limits clipped at [{lo:.2f}, {hi:.2f}] so {n_clipped} extreme outlier(s) do not compress ocean gradients.")

            fig, ax = plt.subplots(figsize=(8.6, 5.6))
            cmap = pick_cmap(var_name, cmap_name)
            if scale_mode_used != "manual" and is_diverging_cmap(cmap) and lo < 0.0 < hi:
                bound = max(abs(lo), abs(hi))
                lo, hi = -bound, bound
            color_limits = [round(float(lo), 4), round(float(hi), 4)]
            mesh = ax.pcolormesh(lons, lats, arr, shading="auto", cmap=cmap, vmin=lo, vmax=hi, zorder=1)
            if params.get("contours", True) and np.sum(np.isfinite(arr)) >= 12:
                try:
                    clipped_arr = np.where(out_mask, np.nan, arr)
                    cs = ax.contour(lons, lats, clipped_arr, levels=7, colors="#0F172A", linewidths=0.55, alpha=0.42, zorder=2)
                    ax.clabel(cs, inline=True, fontsize=7.5, fmt="%.1f")
                except Exception:  # noqa: BLE001
                    pass

            draw_land_mask(ax, float(np.min(lons)), float(np.max(lons)), float(np.min(lats)), float(np.max(lats)))
            if n_clipped > 0:
                oy, ox = np.where(out_mask)
                ax.scatter(lons[ox], lats[oy], marker="^", s=54, facecolor="none", edgecolor="#DC2626", linewidth=1.6, zorder=5, label=f"Outlier ({n_clipped})")
                ax.legend(loc="lower right", fontsize=8.5)

            ax.set_xlim(float(np.min(lons)), float(np.max(lons)))
            ax.set_ylim(float(np.min(lats)), float(np.max(lats)))
            cbar = fig.colorbar(mesh, ax=ax, pad=0.025, extend="both", shrink=0.92)
            units = format_units(ds[var_name].attrs.get("units"))
            cbar.set_label(f"{var_name} [{units}]" if units else var_name)
            apply_geo_ticks(ax, float(np.mean(lats)))
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            title = ds[var_name].attrs.get("long_name") or var_name
            _set_header(fig, ax, title, notes)
            overlay_path = _export_map_overlay(lons, lats, arr, cmap, lo, hi, run_dir)
            overlay_meta = {
                "variable": var_name,
                "units": units,
                "vmin": round(float(lo), 4),
                "vmax": round(float(hi), 4),
                "cmap": cmap_key(var_name, cmap_name),
            }
            spatial_bounds = {
                "west": round(float(np.min(lons)), 4),
                "south": round(float(np.min(lats)), 4),
                "east": round(float(np.max(lons)), 4),
                "north": round(float(np.max(lats)), 4),
            }
            stem = "figure"

        png_path, pdf_path = save_figure_pair(fig, run_dir, stem)
        outputs = [png_path, pdf_path] + ([overlay_path] if overlay_path else [])
        summary: dict[str, Any] = {
            "kind": kind,
            "variable": var_name,
            "bg_var": bg_used,
            "figure_png": str(png_path.resolve()),
            "figure_pdf": str(pdf_path.resolve()),
        }
        if overlay_meta:
            summary["overlay_meta"] = overlay_meta
        if spatial_bounds:
            summary["spatial_bounds"] = spatial_bounds
        if color_limits:
            summary["color_limits"] = color_limits
        if scale_mode_used:
            summary["scale_mode"] = scale_mode_used
    finally:
        ds.close()

    manifest = write_manifest(
        run_dir,
        "plot",
        params,
        inputs=[path],
        outputs=outputs,
        summary=summary,
        warnings=warnings,
    )
    artifacts = {
        "figure_png": str(png_path.resolve()),
        "figure_pdf": str(pdf_path.resolve()),
    }
    if overlay_path:
        artifacts["overlay_png"] = str(overlay_path.resolve())
    return {
        "action": "plot",
        "status": "ok",
        "summary": summary,
        "artifacts": artifacts,
        "warnings": warnings,
        "manifest": manifest,
    }
