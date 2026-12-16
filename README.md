# OceanDSH — Companion Ocean Studio for DeepSeek Harness

OceanDSH turns **DeepSeek Harness (`dsh`)** into a rigorous oceanography workstation without ever interrupting or covering your conversation. Inspect CF-1.10 NetCDF files, download NOAA ERDDAP & Argo GDAC observations, run non-destructive IOOS QARTOD screening, compute TEOS-10 hydrography and Hobday Marine Heatwaves, evaluate multi-model hindcasts with Taylor Diagrams, bridge **OceanGraph** & **XiHe** forecasts, and compile SHA-256 verified dossiers.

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

## First 3 Minutes in Ocean Studio

1. Start `dsh web` and open any conversation.
2. Click **Ocean Studio** in the conversation header (or the wave icon beside the chat input) — Ocean Studio docks cleanly in the **Right Sidebar** beside your live chat.
3. Click **Load Reference Benchmark** on the **Observatory** tab. This generates a clearly labeled synthetic South China Sea suite (spatial SST/SSS/SSH/currents with deliberate QC anomalies, an Argo core profile, a 32-year daily SST/oxygen record, and a multi-model hindcast grid) and renders your first `cmocean` figure.
4. Switch to **Data & QC** to audit CF-1.10 semantics, vertical coordinate classifications, and run **IOOS QARTOD** screening.
5. Open **Analysis & Plots** to inspect **Argo TEOS-10** (`SA`, `CT`, `sigma0`, `MLD`, `ILD`, `BLT`, `OHC`, and `T-S` isopycnal diagram), **Hobday Marine Heatwaves / Hypoxia**, and **Forecast Skill + Polar Taylor Diagrams**.
6. Pin key results and compile a verified Markdown + HTML dossier in **Reports**.

## Companion Architecture & Tools

OceanDSH registers **18 native agent tools**, **3 domain skills** (`ocean-scientist`, `ocean-reproduction`, `oceangraph-bridge`), and inline rich tool cards (`tool.call.toolview`):

| Category | Tools | Capabilities |
|---|---|---|
| Discovery & Data | `ocean_health`, `ocean_catalog`, `ocean_sample`, `ocean_download`, `ocean_erddap_search`, `ocean_float` | Runtime audit, 8 ocean basin presets, NOAA OISST v2.1 & ERSST v5 ERDDAP slicing, live ERDDAP catalog search, Argo GDAC fetch |
| Semantics & QC | `ocean_inspect`, `ocean_subset`, `ocean_summary`, `ocean_quality` | CF-1.10 diagnostics, sigma-coordinate warnings, lossless subsetting, `cos(lat)` statistics, non-destructive IOOS QARTOD screening |
| Science & Graphics | `ocean_plot`, `ocean_argo`, `ocean_events`, `ocean_evaluate` | `cmocean` maps/quivers/sections/series, TEOS-10 Argo & T-S diagrams, Hobday MHW/MCS & hypoxia, multi-model skill & Taylor Diagrams |
| Research & Audit | `ocean_code`, `ocean_reproduce`, `ocean_report`, `ocean_graph` | Python & MATLAB codegen + AST/anti-pattern linter, paper reproduction plans & replay, Markdown/HTML dossiers, OceanGraph & XiHe bridge |

See [Architecture](docs/architecture.md), [Scientific Methods & Limits](docs/methods.md), and [OceanGraph Integration](docs/oceangraph.md).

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

Set `OCEANDSH_LIVE=1` to include live public network tests against NOAA OISST ERDDAP and Argo GDAC float `6902746`.
