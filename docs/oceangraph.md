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

Keep credentials in the process environment and out of prompts, script text and manifest parameters. For offline searches supply an evidence JSON array or an object with an `evidence` or `results` array. The local search matches all query terms case-insensitively.

## Capabilities in OceanDSH

1. **Literature & Event Retrieval (`ocean_graph`)**: Query peer-reviewed oceanography papers and maritime/policy news, returning normalized citations and `evidence.json` SHA-256 hashes that can be pinned directly into **Research**.
2. **Research Workflows (`ocean-deep-research` skill)**: Launch Idea Grounding, Hypothesis Generation, and Claim Verification inside the live DSH conversation while inspecting local NetCDF datasets side-by-side in Ocean Studio.
3. **XiHe Forecast Analysis**: Inspect fields in existing NetCDF outputs (`ocean_graph(mode="xihe_forecast_inspect")`), render regional `cmocean` SST/SSH/current maps (`ocean_plot`), and benchmark XiHe against observations and baseline models (`ocean_evaluate`).

Field inspection cannot verify checkpoint compatibility, model provenance or a successful inference run. OceanDSH does not ship WenHai or XiHe weights.
