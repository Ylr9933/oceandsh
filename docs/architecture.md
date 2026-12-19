# OceanDSH Architecture

OceanDSH follows a strict four-layer modular design so scientific logic, DSH host integration, and UI surfaces evolve independently.

```
client/ (React 19 + TypeScript -> esbuild CJS bundle)
  ├── entry.tsx             DSH slot wiring (sidebarRightTabs, header, input.left, hero, toolview, session panel)
  ├── studio/               5 companion views (Data, Plot, Analyze, Forecast, Research)
  ├── chat/                 Inline tool cards, header toggle, quick dock, hero starter, session panel section
  └── components/           Leaflet BasinMap, FigureStage zoom/PDF/pin, MetricStrip, RuntimeGate

src/ (DSH Cordis Host Plugin, ESM)
  ├── index.js              Composition root & lifecycle cleanup
  ├── runtime/              Python subprocess bridge, one-click bootstrapper, workspace scanner
  ├── tools/                22 tool schemas, scientist and live context prompts, 6 native skills, presentationMeta
  └── api/                  HTTP handlers, server-sent events, run ledger and artifact streaming

python/oceandsh/ (Independent Scientific Package)
  ├── core/                 SHA-256 provenance, Unicode-safe NetCDF I/O, basin & source catalog
  ├── data/                 CF-1.10 inspector, lossless subsetter, ERDDAP/Argo clients, synthetic suite
  ├── science/              Area-weighted stats, QARTOD QC, TEOS-10 Argo, Hobday extremes, forecast skill
  ├── plotting/             cmocean spatial maps, quivers, sections, Argo 4-panel, T-S diagram, Taylor diagram
  ├── workflows/            Python/MATLAB codegen + linter, paper reproduction, MD/HTML reports, OceanGraph
  └── engine.py / cli.py    Unified dispatch & JSON stdin/stdout CLI
```

## From chat to the workbench

DSH tool execution and prompt assembly resolve the same session ID. The sidebar sends it with each API request. The event stream sends an initial context and run snapshot, then publishes activity changes and completed runs. Switching conversations closes the old stream and invalidates in-flight UI responses. The sidebar keeps independent dataset selections for plots, metadata, profiles, events and verification.

Scientific actions save a manifest in `artifacts/ocean/<run-id>/`. The host writes source and session metadata in a separate `.studio.json` beside each manifest and saves pinned IDs per conversation. Pre-existing manifests without that metadata remain available as workspace records. Conversations sharing a filesystem can access the same datasets. Session IDs organize the UI and do not provide filesystem access control.

Workspace scans and background previews avoid hashing and computing full statistics. Explicit inspection creates a reproducible run. Large artifacts are served as streams. In-flight activity and errors without a manifest are transient.

## Extension Guidelines

- **Add a new diagnostic**: Place pure numerical logic under `python/oceandsh/science/`, register its action in `python/oceandsh/engine.py`, expose its schema in `src/tools/catalog.js`, and add a visual control in the relevant `client/studio/` view.
- **UI containment rule**: Never register into `sidebar.panellist` or `main` slots — Ocean Studio stays strictly companion-docked beside the active chat transcript.
