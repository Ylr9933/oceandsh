import { FormEvent, useMemo, useState } from 'react';
import { CheckCircle2, Code2, Copy, FlaskConical, FolderDown, MessageSquare, Sparkles } from 'lucide-react';
import { oceanApi, sendToAgent } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { OceanSelect, OceanSelectOption } from '../components/OceanSelect';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';
import { highlightCodeLines } from '../utils/formatters';

interface ResearchLabViewProps {
  state: StudioState;
  ctx: any;
}

const REPRO_METRIC_OPTIONS: OceanSelectOption[] = [
  { value: 'mld_m', label: 'Mixed Layer Depth', meta: 'm (TEOS-10)' },
  { value: 'blt_m', label: 'Barrier Layer Thickness', meta: 'm' },
  { value: 'ohc_0_300m_gj_m2', label: 'Upper OHC (0–300m)', meta: 'GJ m⁻²' },
  { value: 'mean', label: 'Area-Weighted Mean', meta: 'cos(lat) weighted' },
  { value: 'event_count', label: 'Extreme Event Count', meta: 'events' },
  { value: 'max_intensity_c', label: 'Peak MHW Intensity', meta: '°C' },
];

const CODE_TEMPLATE_OPTIONS: OceanSelectOption[] = [
  { value: 'inspect', label: 'CF-1.10 Dataset Inspection', meta: 'Coordinates, dimensions & units' },
  { value: 'plot_sst', label: 'Area-Weighted SST & cmocean Map', meta: 'Cartopy + Natural Earth coastlines' },
  { value: 'plot_currents', label: 'Geostrophic Current Quiver Map', meta: 'Velocity vectors + speed backdrop' },
  { value: 'argo_mld_ts', label: 'Argo TEOS-10 MLD & QC Filter', meta: 'gsw Conservative T / Absolute S' },
  { value: 'mhw_hobday', label: 'Seasonal Hobday MHW Detection', meta: 'Baseline climatology & P90 spells' },
  { value: 'forecast_eval', label: 'Area-Weighted Forecast Skill', meta: 'Bias, cRMSE, correlation & Taylor' },
];

function fileNameOnly(p?: string): string {
  if (!p) return 'the active dataset';
  return p.split(/[\\/]/).pop() || p;
}

export function ResearchLabView({ state, ctx }: ResearchLabViewProps) {
  const sub = state.activeResearchSub;

  // Empty defaults with descriptive placeholders (zero hardcoded project strings)
  const [ogQuery, setOgQuery] = useState('');
  const [ogMode, setOgMode] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_papers');

  const [paperTitle, setPaperTitle] = useState('');
  const [reproMetric, setReproMetric] = useState('mld_m');
  const [reproExpected, setReproExpected] = useState('');
  const [reproTol, setReproTol] = useState('3.0');
  const [selectedManifest, setSelectedManifest] = useState('');

  const [codeTask, setCodeTask] = useState<'inspect' | 'plot_sst' | 'plot_currents' | 'argo_mld_ts' | 'mhw_hobday' | 'forecast_eval'>('plot_sst');
  const [codeLang, setCodeLang] = useState<'python' | 'matlab'>('python');

  const ogRes = state.lastResults.oceangraph;
  const reproRes = state.lastResults.reproduce;
  const codeRes = state.lastResults.code;
  const candidateRuns = state.runs.filter(r => ['argo', 'evaluate', 'summary', 'events'].includes(r.action));
  const verifiableRuns = state.runs.filter(r => r.action !== 'code' && r.action !== 'report' && r.action !== 'sample');
  const targetManifest = selectedManifest || candidateRuns[0]?.manifestPath || verifiableRuns[0]?.manifestPath || '';

  const manifestOptions: OceanSelectOption[] = useMemo(() => (
    verifiableRuns.map(r => ({
      value: r.manifestPath,
      label: r.humanTitle || r.action.toUpperCase(),
      meta: r.createdAt ? r.createdAt.slice(11, 19) + ' UTC' : r.runId,
    }))
  ), [verifiableRuns]);

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  function handleSearchOceanGraph(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    const q = ogQuery.trim();
    if (!q) {
      showToast('Enter a scientific topic, basin, or ocean phenomenon to search.');
      return;
    }
    void executeStudioAction('oceangraph', { mode: ogMode, query: q, top_k: 6 });
  }

  async function saveScriptToWorkspace() {
    if (!codeRes?.code) return;
    const text = codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab;
    const filename = `${codeTask}.${codeLang === 'python' ? 'py' : 'm'}`;
    const saved = await oceanApi('save_script', { body: { filename, content: text, cwd: state.cwd || undefined } });
    showToast(`Saved script to ${saved.relativePath}`);
  }

  const activeName = fileNameOnly(state.activePath);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {sub === 'oceangraph' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">OceanGraph Knowledge &amp; XiHe Forecast</span>
            <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-muted'}`}>
              {state.statusInfo?.health?.oceangraph_installed ? 'Local Archive + XiHe' : 'Local Archive'}
            </span>
          </div>
          <div className="oc-card-b">
            <form onSubmit={handleSearchOceanGraph} className="ocean-row">
              <div className="ocean-field" style={{ flex: 2 }}>
                <label>Scientific Query</label>
                <input
                  className="ocean-input"
                  value={ogQuery}
                  onChange={e => setOgQuery(e.target.value)}
                  placeholder="Search eddy transport, thermocline dynamics, marine heatwaves…"
                />
              </div>
              <div className="ocean-field" style={{ flex: 1 }}>
                <label>Scope</label>
                <OceanSelect
                  searchable={false}
                  value={ogMode}
                  aria-label="OceanGraph Search Scope"
                  options={[
                    { value: 'search_papers', label: 'Papers & Sections' },
                    { value: 'search_events', label: 'Maritime & Ocean News' },
                    { value: 'search_evidence', label: 'Combined Evidence' },
                  ]}
                  onValueChange={v => setOgMode(v as any)}
                />
              </div>
            </form>
            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const q = ogQuery.trim();
                  if (!q) {
                    showToast('Enter a scientific topic to search.');
                    return;
                  }
                  void executeStudioAction('oceangraph', { mode: ogMode, query: q, top_k: 6 });
                }}
              >
                Search Ocean Literature
              </button>
              <button
                type="button"
                className="ocean-btn"
                onClick={() => {
                  const topic = ogQuery.trim() || 'physical oceanography of our active basin';
                  void askAgent(
                    `Review peer-reviewed literature on ${topic} and compare key physical mechanisms against ${activeName} in ROI [${state.bbox.join(', ')}].`,
                  );
                }}
              >
                <Sparkles size={12} /> Ground Claims with Agent
              </button>
              {state.activePath && (
                <button
                  type="button"
                  className="ocean-btn"
                  disabled={Boolean(state.busyAction)}
                  onClick={() => void executeStudioAction('oceangraph', { mode: 'xihe_forecast_inspect', path: state.activePath }).then(r => {
                    if (r) showToast('Checked XiHe forecast compatibility.');
                  })}
                >
                  Check XiHe Compatibility
                </button>
              )}
            </div>

            {ogRes?.warnings?.length > 0 && (
              <div className="ocean-warning-box">
                {ogRes.warnings.map((w: string) => <div key={w}>{w}</div>)}
              </div>
            )}

            {ogRes?.summary?.mode === 'xihe_forecast_inspect' && (
              <div className="oc-sub-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>XiHe Forecast Compatibility</strong>
                  <span className={`ocean-pill ${ogRes.summary.xihe_compatible ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
                    {ogRes.summary.xihe_compatible ? 'XiHe Fields Detected' : 'Check Variables'}
                  </span>
                </div>
                <MetricStrip
                  items={[
                    { label: 'SSH Field', value: ogRes.summary.detected_fields?.ssh || '—' },
                    { label: 'SST Field', value: ogRes.summary.detected_fields?.sst || '—' },
                    { label: 'Zonal (u)', value: ogRes.summary.detected_fields?.u || '—' },
                    { label: 'Meridional (v)', value: ogRes.summary.detected_fields?.v || '—' },
                  ]}
                />
                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => {
                      const df = ogRes.summary.detected_fields || {};
                      const hasVec = Boolean(df.u && df.v);
                      patchStudio({ activeTab: 'analysis', activeSubLab: 'plots' });
                      void executeStudioAction('plot', {
                        path: state.activePath,
                        kind: hasVec ? 'currents' : 'map',
                        variable: df.sst || df.ssh || state.inspectMeta?.metadata?.variables?.[0]?.name || 'sst',
                        ...(hasVec ? { u_var: df.u, v_var: df.v } : {}),
                        ...(df.ssh ? { bg_var: df.ssh } : {}),
                      });
                    }}
                  >
                    Visualize Forecast Field
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => patchStudio({ activeTab: 'analysis', activeSubLab: 'evaluate' })}
                  >
                    Open Skill Lens
                  </button>
                </div>
              </div>
            )}

            {Array.isArray(ogRes?.citations) && ogRes.citations.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ogRes.citations.map((cit: any, idx: number) => (
                  <div key={idx} style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid var(--oc-border)', background: 'var(--oc-surface-alt)' }}>
                    <div style={{ fontWeight: 600 }}>{cit.title || cit.id || `Source #${idx + 1}`}</div>
                    <div className="ocean-muted" style={{ fontSize: 11 }}>{cit.year || ''} {cit.source || ''}</div>
                    {cit.snippet && <div style={{ marginTop: 4, fontSize: 12 }}>{String(cit.snippet).slice(0, 220)}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {sub === 'reproduce' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><FlaskConical size={14} /> Paper-to-Experiment Replication</span>
          </div>
          <div className="oc-card-b">
            <div className="ocean-row-end">
              <div className="ocean-field">
                <label>Paper / Method Reference</label>
                <input
                  className="ocean-input"
                  value={paperTitle}
                  onChange={e => setPaperTitle(e.target.value)}
                  placeholder="Paper citation, DOI, or diagnostic method…"
                />
              </div>
              <button
                type="button"
                className="ocean-btn"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const ref = paperTitle.trim();
                  if (!ref) {
                    showToast('Enter a paper title, DOI, or diagnostic method to structure.');
                    return;
                  }
                  void executeStudioAction('reproduce', {
                    mode: 'plan',
                    paper: ref,
                    bbox: state.bbox,
                    metric: reproMetric,
                    ...(reproExpected.trim() ? { expected: Number(reproExpected) } : {}),
                    tolerance: Number(reproTol) || 3.0,
                  }).then(r => { if (r) showToast('Structured replication protocol ready.'); });
                }}
              >
                Structure Protocol
              </button>
            </div>

            {reproRes?.plan && (
              <div className="oc-sub-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>Replication Protocol: {reproRes.plan.confirmed_specs?.paper || paperTitle}</strong>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => void askAgent(
                      `Execute this replication protocol for "${reproRes.plan.confirmed_specs?.paper || paperTitle}" over ROI [${state.bbox.join(', ')}] and compare ${reproMetric}${reproExpected.trim() ? ` against ${reproExpected} +/- ${reproTol}` : ''}.`,
                    )}
                  >
                    Run Protocol with Agent
                  </button>
                </div>
                <div className="ocean-grid-2">
                  <div>
                    <div className="ocean-kpi-label">Confirmed From Paper</div>
                    <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                      ROI: [{(reproRes.plan.confirmed_specs?.region_bbox || state.bbox).join(', ')}] · Metric: {reproRes.plan.confirmed_specs?.target_metric || reproMetric}
                    </div>
                  </div>
                  <div>
                    <div className="ocean-kpi-label">Inferred Physical Defaults</div>
                    <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                      {Array.isArray(reproRes.plan.inferred_defaults)
                        ? reproRes.plan.inferred_defaults.slice(0, 2).join('; ')
                        : reproRes.plan.inferred_defaults && typeof reproRes.plan.inferred_defaults === 'object'
                          ? Object.values(reproRes.plan.inferred_defaults).slice(0, 2).join(' · ')
                          : 'IOOS QARTOD · cos(latitude) weighting'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="ocean-row">
              <div className="ocean-field" style={{ flex: 2 }}>
                <label>Recorded Finding to Verify</label>
                <OceanSelect
                  value={targetManifest}
                  options={manifestOptions}
                  placeholder="Run an analysis first…"
                  aria-label="Recorded Finding to Verify"
                  disabled={manifestOptions.length === 0}
                  onValueChange={v => setSelectedManifest(v)}
                />
              </div>
              <div className="ocean-field">
                <label>Target Metric</label>
                <OceanSelect
                  searchable={false}
                  value={reproMetric}
                  options={REPRO_METRIC_OPTIONS}
                  aria-label="Replication Target Metric"
                  onValueChange={v => setReproMetric(v)}
                />
              </div>
            </div>

            <div className="ocean-row">
              <div className="ocean-field">
                <label>Expected Value</label>
                <input
                  className="ocean-input"
                  value={reproExpected}
                  onChange={e => setReproExpected(e.target.value)}
                  placeholder="e.g. 35.0"
                />
              </div>
              <div className="ocean-field">
                <label>Tolerance</label>
                <input
                  className="ocean-input"
                  value={reproTol}
                  onChange={e => setReproTol(e.target.value)}
                  placeholder="3.0"
                />
              </div>
            </div>

            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={!targetManifest || !reproExpected.trim() || Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('reproduce', {
                  mode: 'replay',
                  manifest_path: targetManifest,
                  metric: reproMetric,
                  expected: Number(reproExpected),
                  tolerance: Number(reproTol) || 3.0,
                })}
              >
                Verify Against Reference
              </button>
              <button
                type="button"
                className="ocean-btn"
                onClick={() => void askAgent(
                  `Audit the reproducibility of ${paperTitle.trim() || 'our target metric'} (${reproMetric}${reproExpected.trim() ? ` vs reference ${reproExpected} +/- ${reproTol}` : ''}) on ${activeName} and explain physical discrepancies.`,
                )}
              >
                <MessageSquare size={12} /> Audit with Agent
              </button>
            </div>

            {reproRes?.summary?.mode === 'replay' && (
              <MetricStrip
                items={[
                  { label: 'Outcome', value: reproRes.summary.passed ? 'MATCHED' : 'DEVIATION' },
                  { label: 'Reference', value: reproRes.summary.expected },
                  { label: 'Computed', value: reproRes.summary.actual },
                  { label: 'Diff', value: reproRes.summary.abs_diff },
                  { label: 'Input Files', value: reproRes.summary.input_hashes_verified ? 'Unchanged' : 'Modified' },
                ]}
              />
            )}
          </div>
        </div>
      )}

      {sub === 'code' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Code2 size={14} /> Reproducible Analysis Scripts</span>
            {codeRes?.code?.audit && (
              <span className={`ocean-pill ${codeRes.code.audit.syntax_valid ? 'ocean-pill-ok' : 'ocean-pill-alert'}`}>
                <CheckCircle2 size={11} /> {codeRes.code.audit.syntax_valid ? 'Syntax & Physics Checked' : 'Check Syntax'}
              </span>
            )}
          </div>
          <div className="oc-card-b">
            <div className="ocean-row-end">
              <div className="ocean-field">
                <label>Scientific Template</label>
                <OceanSelect
                  searchable={false}
                  value={codeTask}
                  options={CODE_TEMPLATE_OPTIONS}
                  aria-label="Scientific Code Template"
                  onValueChange={v => setCodeTask(v as any)}
                />
              </div>
              <div className="ocean-segmented">
                <button type="button" aria-pressed={codeLang === 'python'} onClick={() => setCodeLang('python')}>Python</button>
                <button type="button" aria-pressed={codeLang === 'matlab'} onClick={() => setCodeLang('matlab')}>MATLAB</button>
              </div>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const meta = state.inspectMeta?.metadata;
                  const firstVar = meta?.variables?.find((v: any) => !String(v.name).toUpperCase().endsWith('_QC'))?.name;
                  void executeStudioAction('code', {
                    task: codeTask,
                    path: state.activePath || 'ocean_dataset.nc',
                    ...(firstVar ? { variable: firstVar } : {}),
                    ...(meta?.vertical_coordinate?.name ? { depth_name: meta.vertical_coordinate.name } : {}),
                  });
                }}
              >
                Generate Script
              </button>
            </div>

            {codeRes?.code && (
              <>
                <pre className="ocean-code">
                  {highlightCodeLines(codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab, codeLang)}
                </pre>
                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => {
                      const text = codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab;
                      void navigator.clipboard?.writeText(text);
                      showToast(`Copied ${codeLang.toUpperCase()} script.`);
                    }}
                  >
                    <Copy size={12} /> Copy
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => void saveScriptToWorkspace()}
                  >
                    <FolderDown size={12} /> Save to Workspace
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => void askAgent(
                      `Adapt and run this ${codeLang.toUpperCase()} (${codeTask}) workflow on ${activeName}, verifying CF units and cos(lat) weighting.`,
                    )}
                  >
                    <MessageSquare size={12} /> Refine &amp; Run with Agent
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
