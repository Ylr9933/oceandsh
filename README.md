# OceanGPT for DSH — AI Research Assistant for Oceanographers

**OceanGPT for DSH** brings local NetCDF data workflows, scientific Python/MATLAB execution, publication-grade visualization, public ocean data acquisition, and forecast evaluation directly beside your conversation in **DeepSeek Harness (DSH)**.

Users work out of the box with their own DSH model key (free, unlimited local analysis, plotting, and public data downloads). Configure an optional **OceanGPT Key** only when you need managed OceanGPT models, professional data services, or XiHe cloud forecast services.

---

## 1. One-Command Installation

### Requirements
- **DeepSeek Harness** `^0.3.0-rc.3`
- **Node.js** `24.22.3+` and `npm`
- **Python** `3.11`–`3.13` (or [`uv`](https://docs.astral.sh/uv/) for faster setup)

### Install
```sh
npm run install:plugin
```

This single command:
1. Installs Node build dependencies and compiles the companion **OceanGPT Studio** right-sidebar panel (`client/dist/panel.js`).
2. Creates a private `.venv`, installs the scientific Python stack (`numpy`, `scipy`, `xarray`, `netCDF4`, `h5netcdf`, `matplotlib`, `gsw`, `cmocean`, `pandas`, with automatic Tsinghua PyPI fallback if needed), and links a sibling `OceanGraph` checkout when present.
3. Registers the plugin into your DSH `web` profile (`dsh plugin --profile web add <checkout-path>`).

> **Manual DSH install**: run `npm run setup && npm run build`, then open **DSH → Plugins → Add Plugin** and enter the absolute repository path. Set `OCEANDSH_PYTHON` to reuse an existing scientific Python executable.

---

## 2. Two Usage Modes & OceanGPT Key Configuration

| Capability | Own Model Key (BYOK · Free) | OceanGPT Key (Optional) |
|---|---|---|
| Use your configured DSH model (DeepSeek, etc.) | Yes (Default) | Optional |
| Local NetCDF & TEOS-10 analysis | Unlimited | Unlimited |
| Local publication plotting & code execution | Unlimited | Unlimited |
| Public ocean data download (NOAA OISST/ERSST, Argo) | Unlimited | Unlimited |
| Managed OceanGPT cloud models | — | Yes |
| Professional ocean data services | — | Yes |
| XiHe / WenHai cloud forecast services | — | Yes (coming soon) |

### Configuring OceanGPT Key (Optional)
1. Click **Free Local / OceanGPT Key** in the top bar of the **OceanGPT Studio** right sidebar.
2. Paste your `OceanGPT Key` (stored locally with user-only permissions in `~/.oceangpt/config.json`) — or export `OCEANGPT_API_KEY` in your environment.
3. Without a key, every local data, analysis, plotting, QC, Argo, extremes, hindcast evaluation, and reporting feature remains permanently free and unlimited.

---

## 3. Three Core Skills & Three Real Cases

OceanGPT automatically identifies user intent across **3 core skills**, executes native tools, saves results locally, and syncs live to the companion panel:

| Skill | Scope | Real User Prompt Example |
|---|---|---|
| **`ocean-data`** (Ocean Data) | Search, download, and crop regional NetCDF & Argo datasets | *"Download 2025 East China Sea sea surface temperature data"* |
| **`ocean-analysis`** (Ocean Analysis) | Batch NetCDF inspection, statistics, TEOS-10, QARTOD QC, extremes, publication plots & Python/MATLAB codegen | *"Analyze all .nc files in the current directory and plot monthly mean SST"* |
| **`ocean-forecast`** (Ocean Forecast) | XiHe / WenHai forecast queries & visualization, persistence baseline, multi-model Taylor evaluation | *"Use XiHe to inspect 7-day ocean current changes near Zhoushan"* |

### Case 1 — Ocean Data: 2025 East China Sea SST
Ask *"Download 2025 East China Sea sea surface temperature data"* (or select **East China Sea + Full Year 2025** in **Data**). `ocean_download` automatically splits annual NOAA OISST v2.1 requests into quarterly ERDDAP chunks with mirror/retry fallback and saves the stitched NetCDF directly to `data/ocean/noaa/`.

### Case 2 — Ocean Analysis: Batch Directory Monthly Mean SST
Ask *"Analyze all .nc files in the current directory and plot monthly mean SST"*. `ocean_inspect({ path: "." })` inventories all local `.nc` files, and `ocean_run_code` executes Unicode-safe `xarray` + `cmocean` + offline Natural Earth coastlines (`draw_land_mask`), saving PNG & PDF figures locally and displaying them immediately in **OceanGPT Studio**.

### Case 3 — Ocean Forecast: 7-Day Zhoushan Currents (XiHe)
Ask *"Use XiHe to inspect 7-day ocean current changes near Zhoushan"*. When the XiHe cloud forecast endpoint is connected with an OceanGPT Key, OceanGPT routes directly to cloud forecasts; before launch (or in Free Local Mode), it focuses Zhoushan `[121, 29, 125, 32]`, explains key activation transparently, and lets you inspect any local XiHe/WenHai NetCDF files, run a persistence baseline, or evaluate multi-model hindcasts with Taylor diagrams.

---

## Native Tools & CLI

OceanGPT registers 22 native tools under the 3 core skills:

| Workflow | Tools |
|---|---|
| Runtime & View | `ocean_health`, `ocean_catalog`, `ocean_studio_focus` |
| Ocean Data | `ocean_sample`, `ocean_download`, `ocean_erddap_search`, `ocean_float_search`, `ocean_float`, `ocean_subset` |
| Ocean Analysis | `ocean_inspect`, `ocean_summary`, `ocean_quality`, `ocean_argo`, `ocean_events`, `ocean_plot`, `ocean_code`, `ocean_run_code`, `ocean_reproduce`, `ocean_report`, `ocean_graph` |
| Ocean Forecast | `ocean_forecast`, `ocean_evaluate` |

**Unattended CLI**:
```sh
.venv/bin/oceandsh --action inspect --params '{"path":"."}'
```

**Verification**:
```sh
npm run check:english
npm run typecheck
npm run build
npm test
npm run test:py
```

See [Architecture](docs/architecture.md), [Scientific methods and limits](docs/methods.md), and [OceanGraph integration](docs/oceangraph.md).
