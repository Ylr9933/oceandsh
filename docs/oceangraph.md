# OceanGraph & XiHe Forecast Integration

OceanDSH connects directly to [OceanGraph](https://github.com/OceanGPT/OceanGraph) for traceable ocean literature/news retrieval, research workflows, and **XiHe** forecast field inspection.

## Setup

If `OceanGraph` is checked out beside `oceandsh-v2` (at `../OceanGraph/OceanGraph/oceangraph`), `npm run setup` installs its CLI automatically into `.venv`. Otherwise install it manually into the active Python environment:

```sh
.venv/bin/python -m pip install -e /path/to/OceanGraph/OceanGraph/oceangraph
```

To enable hosted paper and maritime news retrieval, export your personal credentials before launching `dsh web`:

```sh
export OCEANGRAPH_API_BASE_URL=https://oceangraph.zjukg.cn
export OCEANGRAPH_API_KEY=your_personal_token
```

Credentials are forwarded **only** when invoking `ocean_graph` retrieval commands and are never persisted inside repositories or manifests.

## Capabilities in OceanDSH

1. **Literature & Event Retrieval (`ocean_graph`)**: Query peer-reviewed oceanography papers and maritime/policy news, returning normalized citations and `evidence.json` SHA-256 hashes that can be pinned directly into **Reports**.
2. **Research Workflows (`oceangraph-bridge` skill)**: Launch Idea Grounding, Hypothesis Generation, and Claim Verification inside the live DSH conversation while inspecting local NetCDF datasets side-by-side in Ocean Studio.
3. **XiHe Forecast Analysis**: Inspect verified XiHe forecast NetCDF outputs (`ocean_graph(mode="xihe_forecast_inspect")`), render regional `cmocean` SST/SSH/current maps (`ocean_plot`), and benchmark XiHe against observations and baseline models (`ocean_evaluate`).
