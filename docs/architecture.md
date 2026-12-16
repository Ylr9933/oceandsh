# OceanDSH Architecture

OceanDSH follows a strict four-layer modular design so scientific logic, DSH host integration, and UI surfaces evolve independently.

```
client/ (React 19 + TypeScript -> esbuild CJS bundle)
  ├── entry.tsx             DSH slot wiring (sidebarRightTabs, header, input.left, hero, toolview, session panel)
  ├── studio/               5 companion views (Observatory, Data & QC, Analysis & Plots, Research Lab, Reports)
  ├── chat/                 Inline tool cards, header toggle, quick dock, hero starter, session panel section
  └── components/           BasinMap SVG, FigureStage zoom/PDF/pin, MetricStrip, RuntimeGate

src/ (DSH Cordis Host Plugin, ESM)
  ├── index.js              Composition root & lifecycle cleanup
  ├── runtime/              Python subprocess bridge, one-click bootstrapper, workspace scanner
  ├── tools/                18 tool schemas, scientist system prompt, 3 native skills, presentationMeta
  └── api/                  REST handlers & path-traversal-proof artifact streaming

python/oceandsh/ (Independent Scientific Package)
  ├── core/                 SHA-256 provenance, Unicode-safe NetCDF I/O, basin & source catalog
  ├── data/                 CF-1.10 inspector, lossless subsetter, ERDDAP/Argo clients, synthetic suite
  ├── science/              Area-weighted stats, QARTOD QC, TEOS-10 Argo, Hobday extremes, forecast skill
  ├── plotting/             cmocean spatial maps, quivers, sections, Argo 4-panel, T-S diagram, Taylor diagram
  ├── workflows/            Python/MATLAB codegen + linter, paper reproduction, MD/HTML reports, OceanGraph
  └── engine.py / cli.py    Unified dispatch & JSON stdin/stdout CLI
```

## Extension Guidelines

- **Add a new diagnostic**: Place pure numerical logic under `python/oceandsh/science/`, register its action in `python/oceandsh/engine.py`, expose its schema in `src/tools/catalog.js`, and add a visual control in the relevant `client/studio/` view.
- **UI containment rule**: Never register into `sidebar.panellist` or `main` slots — Ocean Studio stays strictly companion-docked beside the active chat transcript.
