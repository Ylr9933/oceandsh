"""Spatial maps, ocean current vector fields, vertical sections, and Hovmoller/time-series plots."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import matplotlib.pyplot as plt
import numpy as np

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path
from ..data.inspect import LAT_ALIASES, LON_ALIASES, TIME_ALIASES, classify_vertical_coordinate, find_coord_name
from .style import apply_editorial_style, apply_geo_ticks, pick_cmap, save_figure_pair


def _select_slice(da, time_index: int = 0, depth_index: int = 0, time_name: str | None = None, vert_name: str | None = None):
    notes: list[str] = []
    if time_name and time_name in da.dims:
        t_idx = min(max(0, time_index), da.sizes[time_name] - 1)
        t_val = str(da[time_name].values[t_idx])[:19]
        da = da.isel({time_name: t_idx})
        notes.append(f"time = {t_val}")
    if vert_name and vert_name in da.dims:
        z_idx = min(max(0, depth_index), da.sizes[vert_name] - 1)
        z_val = float(da[vert_name].values[z_idx])
        da = da.isel({vert_name: z_idx})
        notes.append(f"{vert_name} = {z_val:g}")
    return da, notes


def _set_titled_header(ax, title: str, notes: list[str]) -> None:
    """Place left-aligned figure title and non-overlapping axes-anchored slice subtitle."""
    ax.set_title(title, loc="left", pad=22 if notes else 10)
    if notes:
        ax.text(0.0, 1.012, " | ".join(notes), transform=ax.transAxes, fontsize=8.8, color="#475569", va="bottom", ha="left")


def render_ocean_plot(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Render spatial map, current quiver field, vertical section, or time-series/Hovmoller figure."""
    apply_editorial_style()
    path = resolve_input_path(params["path"], cwd=cwd)
    kind = str(params.get("kind") or "map").strip().lower()
    var_name = str(params.get("variable") or "sst").strip()
    cmap_name = params.get("cmap")
    time_idx = int(params.get("time_index") or 0)
    depth_idx = int(params.get("depth_index") or 0)
    run_dir = create_run_dir(cwd=cwd)
    warnings: list[str] = []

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

            u_da, notes = _select_slice(ds[u_var], time_idx, depth_idx, time_name, vert_name)
            v_da, _ = _select_slice(ds[v_var], time_idx, depth_idx, time_name, vert_name)
            u_arr = np.asarray(u_da.transpose(lat_name, lon_name).values, dtype=float)
            v_arr = np.asarray(v_da.transpose(lat_name, lon_name).values, dtype=float)
            lons = np.asarray(ds[lon_name].values, dtype=float)
            lats = np.asarray(ds[lat_name].values, dtype=float)
            speed = np.hypot(u_arr, v_arr)

            bg_var = str(params.get("bg_var") or "").strip()
            fig, ax = plt.subplots(figsize=(8.6, 5.4))
            ax.set_facecolor("#CBD5E1")  # Coastal land slate behind NaN ocean masks
            if bg_var and bg_var in ds.data_vars:
                bg_da, _ = _select_slice(ds[bg_var], time_idx, depth_idx, time_name, vert_name)
                bg_arr = np.asarray(bg_da.transpose(lat_name, lon_name).values, dtype=float)
                cmap = pick_cmap(bg_var, cmap_name)
                mesh = ax.pcolormesh(lons, lats, bg_arr, shading="auto", cmap=cmap)
                units = ds[bg_var].attrs.get("units", "")
                cb_label = f"{bg_var} [{units}]" if units else bg_var
                title = f"{ds[bg_var].attrs.get('long_name') or bg_var} + Surface Currents"
            else:
                cmap = pick_cmap("speed", cmap_name)
                mesh = ax.pcolormesh(lons, lats, speed, shading="auto", cmap=cmap)
                cb_label = f"Current Speed [{ds[u_var].attrs.get('units', 'm s-1')}]"
                title = "Ocean Current Velocity Field"

            cbar = fig.colorbar(mesh, ax=ax, pad=0.025, extend="both")
            cbar.set_label(cb_label)

            step_x = max(1, len(lons) // 20)
            step_y = max(1, len(lats) // 18)
            q = ax.quiver(
                lons[::step_x],
                lats[::step_y],
                u_arr[::step_y, ::step_x],
                v_arr[::step_y, ::step_x],
                color="#0F172A",
                alpha=0.85,
                scale_units="inches",
                scale=2.2,
                width=0.0028,
            )
            ref_speed = round(float(np.nanpercentile(speed[np.isfinite(speed)], 90)), 2) if np.any(np.isfinite(speed)) else 0.5
            ref_speed = max(ref_speed, 0.1)
            ax.quiverkey(q, 0.88, 1.03, ref_speed, f"{ref_speed:.2f} m/s", labelpos="E", coordinates="axes")

            apply_geo_ticks(ax)
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            _set_titled_header(ax, title, notes)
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
                slice_idx = int(params.get("slice_index") or da.sizes[other] // 2)
                slice_idx = min(max(0, slice_idx), da.sizes[other] - 1)
                notes.append(f"{other} = {float(da[other].values[slice_idx]):.2f}")
                da = da.isel({other: slice_idx})
            if da.ndim != 2 or horiz not in da.dims or vert_name not in da.dims:
                raise ValueError(f"Section requires a 2D ({vert_name}, {horiz}) slice; got dims {da.dims}.")
            arr = np.asarray(da.transpose(vert_name, horiz).values, dtype=float)
            x_vals = np.asarray(da[horiz].values, dtype=float)
            z_vals = np.asarray(da[vert_name].values, dtype=float)

            fig, ax = plt.subplots(figsize=(8.6, 5.0))
            cmap = pick_cmap(var_name, cmap_name)
            cf = ax.contourf(x_vals, z_vals, arr, levels=18, cmap=cmap, extend="both")
            cs = ax.contour(x_vals, z_vals, arr, levels=8, colors="#1E293B", linewidths=0.55, alpha=0.55)
            ax.clabel(cs, inline=True, fontsize=7.5, fmt="%.1f")
            ax.invert_yaxis()
            cbar = fig.colorbar(cf, ax=ax, pad=0.025)
            units = ds[var_name].attrs.get("units", "")
            cbar.set_label(f"{var_name} [{units}]" if units else var_name)
            ax.set_xlabel(horiz)
            ax.set_ylabel(f"{vert_name} [{vert.get('units') or ''}]".strip())
            _set_titled_header(ax, f"Vertical Section: {ds[var_name].attrs.get('long_name') or var_name}", notes)
            stem = "section"

        elif kind == "timeseries":
            if var_name not in ds.data_vars:
                raise ValueError(f"Variable '{var_name}' not found.")
            da = ds[var_name]
            if da.ndim > 1 and time_name and time_name in da.dims:
                spatial = [d for d in da.dims if d != time_name]
                da = da.mean(dim=spatial, skipna=True)
                warnings.append(f"Averaged over {spatial} to render 1D time series.")
            x_vals = np.arange(da.size)
            if time_name and time_name in da.coords:
                x_labels = [str(v)[:10] for v in da[time_name].values]
            else:
                x_labels = [str(i) for i in x_vals]
            y_vals = np.asarray(da.values, dtype=float)
            fig, ax = plt.subplots(figsize=(8.8, 4.2))
            ax.plot(x_vals, y_vals, color="#0B4F6C", linewidth=1.6, label=var_name)
            if y_vals.size >= 15:
                win = max(5, min(31, y_vals.size // 10))
                kernel = np.ones(win) / win
                smooth = np.convolve(np.nan_to_num(y_vals, nan=float(np.nanmean(y_vals))), kernel, mode="same")
                ax.plot(x_vals, smooth, color="#C85A32", linewidth=1.8, linestyle="--", label=f"{win}-step mean")
            tick_step = max(1, len(x_vals) // 8)
            ax.set_xticks(x_vals[::tick_step])
            ax.set_xticklabels(x_labels[::tick_step], rotation=20, ha="right")
            units = ds[var_name].attrs.get("units", "")
            ax.set_ylabel(f"{var_name} [{units}]" if units else var_name)
            ax.set_title(f"Time Series: {ds[var_name].attrs.get('long_name') or var_name}", loc="left")
            ax.legend(loc="upper right")
            stem = "timeseries"

        else:
            # Default: 2D spatial scalar map
            if var_name not in ds.data_vars:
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

            fig, ax = plt.subplots(figsize=(8.6, 5.2))
            ax.set_facecolor("#CBD5E1")
            cmap = pick_cmap(var_name, cmap_name)
            mesh = ax.pcolormesh(lons, lats, arr, shading="auto", cmap=cmap)
            if params.get("contours", True) and np.sum(np.isfinite(arr)) >= 12:
                try:
                    cs = ax.contour(lons, lats, arr, levels=7, colors="#0F172A", linewidths=0.5, alpha=0.4)
                    ax.clabel(cs, inline=True, fontsize=7.5, fmt="%.1f")
                except Exception:  # noqa: BLE001
                    pass
            cbar = fig.colorbar(mesh, ax=ax, pad=0.025, extend="both")
            units = ds[var_name].attrs.get("units", "")
            cbar.set_label(f"{var_name} [{units}]" if units else var_name)
            apply_geo_ticks(ax)
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            title = ds[var_name].attrs.get("long_name") or var_name
            _set_titled_header(ax, title, notes)
            stem = "figure"

        png_path, pdf_path = save_figure_pair(fig, run_dir, stem)
        summary = {
            "kind": kind,
            "variable": var_name,
            "figure_png": str(png_path.resolve()),
            "figure_pdf": str(pdf_path.resolve()),
        }
    finally:
        ds.close()

    manifest = write_manifest(
        run_dir,
        "plot",
        params,
        inputs=[path],
        outputs=[png_path, pdf_path],
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "plot",
        "status": "ok",
        "summary": summary,
        "artifacts": {
            "figure_png": str(png_path.resolve()),
            "figure_pdf": str(pdf_path.resolve()),
        },
        "warnings": warnings,
        "manifest": manifest,
    }
