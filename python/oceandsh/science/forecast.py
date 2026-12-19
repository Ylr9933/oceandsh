"""Persistence forecast referenced to a single analysis time."""

from pathlib import Path

import numpy as np

from ..core.provenance import create_run_dir, write_manifest
from ..core.validation import open_netcdf_dataset, resolve_input_path, save_netcdf_dataset
from ..data.inspect import TIME_ALIASES, find_coord_name


def forecast_persistence(params: dict, cwd: str | Path | None = None) -> dict:
    """Hold the specified analysis field fixed for each subsequent valid day."""
    path = resolve_input_path(params["path"], cwd)
    days = int(params.get("lead_days", 7))
    variable = params["variable"]
    if not 1 <= days <= 30:
        raise ValueError("Set lead_days between 1 and 30.")
    warnings = ["Persistence baseline only. No dynamical evolution, forcing or learned model was used."]
    with open_netcdf_dataset(path) as ds:
        time = find_coord_name(ds, TIME_ALIASES, {"time"})
        if variable not in ds.data_vars or not time or time not in ds[variable].dims:
            raise ValueError("Select a field with an explicit time dimension.")
        dates = ds[time].values
        if not np.issubdtype(dates.dtype, np.datetime64) or np.isnat(dates).any() or not np.all(dates[1:] > dates[:-1]):
            raise ValueError("Persistence requires increasing, decoded Gregorian times.")
        index = int(params.get("time_index", len(dates) - 1))
        if not 0 <= index < len(dates):
            raise ValueError("Invalid initialization index.")
        analysis = ds[variable].isel({time: index}, drop=True)
        if analysis.nbytes * days > 512 * 1024**2:
            raise ValueError("Subset the input first. Forecast exceeds 512 MiB uncompressed.")
        if not np.isfinite(analysis.values).any():
            raise ValueError("No finite values at the selected initialization time.")
        reference = dates[index]
        valid_times = reference + np.arange(1, days + 1).astype("timedelta64[D]")
        synthetic = "synthetic" in str(ds.attrs.get("title", "")).lower()
        if synthetic:
            warnings.append("Synthetic initialization. For workflow checks only.")
        result = analysis.expand_dims({time: valid_times}).to_dataset().drop_encoding()
        result[time].attrs.update(standard_name="time", axis="T")
        result = result.assign_coords(forecast_reference_time=reference)
        result.forecast_reference_time.attrs["standard_name"] = "forecast_reference_time"
        result.attrs.update(title=("Synthetic " if synthetic else "") + "Persistence baseline", model="persistence")
        run_dir = create_run_dir(cwd)
        output = save_netcdf_dataset(result, run_dir / f"persistence_{run_dir.name}.nc")
    summary = dict(model="persistence", variable=variable, lead_days=days, time_index=index,
                   reference_time=str(reference), valid_until=str(valid_times[-1]), synthetic=synthetic)
    manifest = write_manifest(run_dir, "forecast", params, inputs=[path], outputs=[output],
                              summary=summary, warnings=warnings)
    return dict(action="forecast", status="ok", summary=summary, warnings=warnings,
                artifacts={"dataset_nc": str(output.resolve())}, manifest=manifest)
