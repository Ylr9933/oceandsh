# OceanDSH — Companion Ocean Studio for DeepSeek Harness

OceanDSH puts a scientific workbench beside your conversation in **DeepSeek Harness (DSH)**. Select a region and a dataset, ask the agent to analyze them, and inspect the resulting figures, numerical diagnostics, warnings and run records in Ocean Studio. The same scientific engine runs locally from the command line.

## Requirements

- **DeepSeek Harness** `^0.3.0-rc.3`
- **Node.js** `24.22.3+` (24 series or newer) and `npm`
- **Python** `3.11`–`3.13` (or [`uv`](https://docs.astral.sh/uv/) for zero-friction setup)

## One-Command Install

Clone or check out this repository, then run:

```sh
npm run install:plugin
```

This single command:
1. Installs Node build dependencies and compiles the companion **Ocean Studio** bundle (`client/dist/panel.js`).
2. Creates a private `.venv`, installs scientific packages (`numpy`, `scipy`, `xarray`, `netCDF4`, `h5netcdf`, `matplotlib`, `gsw`, `cmocean`, `pandas`), and links a sibling `OceanGraph` checkout if present.
3. Registers the plugin into your DSH `web` profile via `dsh plugin --profile web add <checkout-path>`.

> If your organization manages DSH externally, run `npm run setup && npm run build`, then add the absolute checkout path in **DSH → Plugins → Add Plugin**. Set `OCEANDSH_PYTHON` to reuse an existing scientific Python executable.

## A first experiment

Start `dsh web`, open a conversation and choose **Ocean Studio** in its header. The five views share a workspace.

1. In **Data**, draw a region or choose a basin. Download NOAA OISST, fetch an Argo profile, or load the synthetic South China Sea benchmark to work offline.
2. In **Plot**, select a compatible dataset, variable, time and depth. Render a map, vector field, section or series and export PNG or PDF.
3. In **Analyze**, inspect the full metadata, check units and missing values, run QC, or create a geographic subset. Use the Argo and event panels for TEOS-10 profiles, marine heatwaves, cold spells, oxygen and SST anomalies.
4. In **Forecast**, choose a grid for a daily persistence forecast or compare aligned observations and model variables in a hindcast file. The synthetic scores demonstrate the workflow only. Remote forecast requests go to the agent and require separate access to products or inference infrastructure.
5. In **Research**, search local JSON evidence or use a configured OceanGraph installation. Pin runs to select evidence for a Markdown and HTML report. Without pins the report uses up to eight recent eligible runs. Expand **Included runs** to edit the selection without changing your pins.

## Working with the agent

Try asking *“Use the active dataset to plot the surface temperature at the second time step. Show the units and tell me how many values are missing.”* The conversation receives the active dataset, variable, time and depth indices, view and study bounds. The selected bounds describe a study area. Use an explicit subset before computing regional statistics on a larger file.

Open **Run history** to inspect tool progress, failures, inputs and outputs. **Follow Agent** opens incoming results automatically. Turn it off to continue editing and reopen a result from history later. The stream covers OceanDSH tools invoked by the agent and Studio. General chat and external shell commands are outside that stream.

## Native tools

OceanDSH registers 22 tools and six DSH skills.

| Workflow | Tools |
|---|---|
| Runtime and view | `ocean_health`, `ocean_catalog`, `ocean_studio_focus` |
| Data | `ocean_sample`, `ocean_download`, `ocean_erddap_search`, `ocean_float_search`, `ocean_float` |
| Analysis | `ocean_inspect`, `ocean_subset`, `ocean_summary`, `ocean_quality`, `ocean_argo`, `ocean_events` |
| Plot and forecast | `ocean_plot`, `ocean_forecast`, `ocean_evaluate` |
| Research | `ocean_code`, `ocean_run_code`, `ocean_reproduce`, `ocean_report`, `ocean_graph` |

**Use trusted code only.** `ocean_run_code` executes Python in the local environment with the user's permissions. Review generated scripts and keep credentials out of parameters and reports.

See [Architecture](docs/architecture.md), [Scientific methods and limits](docs/methods.md) and [OceanGraph integration](docs/oceangraph.md).

## Unattended CLI Usage

```sh
.venv/bin/oceandsh --action inspect --params '{"path":"data.nc"}'
```

On Windows: `.venv\Scripts\oceandsh.exe --action sample`.

## Testing & Verification

```sh
npm run check:english
npm run typecheck
npm run build
npm test
npm run test:py
```

Set `OCEANDSH_LIVE=1` to include live public network tests against NOAA OISST (ERDDAP or NCEI) and Argo GDAC float `6902746`.
