import { useState } from 'react';
import { Activity, ChevronDown, Pin } from 'lucide-react';
import { t, useLocale } from '../i18n';
import { openRun, patchStudio, togglePinRun, type StudioState } from '../state/studioStore';
import { formatToolTitle } from '../utils/formatters';

export function ActivityLog({ state }: { state: StudioState }) {
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const rows = [...state.activity, ...state.runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = rows.find(r => r.status === 'running') || rows[0];
  const title = (row: typeof latest) => {
    const source = row.source === 'agent' ? 'Agent' : row.source === 'studio' ? 'Studio' : t('live.disk');
    const tool = row.action === 'oceangraph' ? 'ocean_graph' : 'ocean_' + row.action;
    return source + ' · ' + formatToolTitle(tool, row.action, 'summary' in row ? row.summary : undefined, locale);
  };
  const status = (s: string) => t(s === 'running' ? 'live.running' : s === 'error' ? 'live.error' : 'live.ok');
  return (
    <section className="oc-log">
      <div className="oc-log-head">
        <button type="button" className="oc-log-toggle" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <Activity size={14} color={state.liveConnected ? 'var(--oc-teal)' : 'var(--oc-amber)'} />
          <strong>{t('live.history')} {rows.length || ''}</strong>
          <span aria-live="polite">{!state.liveConnected ? t('live.manual') : latest && title(latest) + ' · ' + status(latest.status)}</span>
          <ChevronDown size={13} style={{transform: expanded ? 'rotate(180deg)' : ''}} />
        </button>
        <label><input type="checkbox" checked={state.followAgent} onChange={e => patchStudio({ followAgent: e.target.checked })} />{t('live.follow')}</label>
      </div>
      {expanded && <div className="oc-log-list">
        {!rows.length && <p>{t('live.empty')}</p>}
        {rows.map(row => {
          const run = 'runId' in row ? row : null;
          const pinned = run && state.pinnedRunIds.includes(run.runId);
          return <div className="oc-log-row" key={'runId' in row ? row.runId : row.id}>
            <div className="ocean-row">
              <time title={row.createdAt}>{new Date(row.createdAt).toLocaleTimeString()}</time>
              <strong>{title(row)}</strong>
              <span className={'ocean-pill ' + (row.status === 'error' ? 'ocean-pill-danger' : 'ocean-pill-ok')}>{status(row.status)}</span>
              {run && <>
                <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => { openRun(run); setExpanded(false); }}>{t('live.open')}</button>
                <button type="button" aria-pressed={!!pinned} className={'ocean-btn ocean-btn-sm' + (pinned ? ' ocean-btn-primary' : '')} onClick={() => void togglePinRun(run.runId)}>
                  <Pin size={11}/>{t(pinned ? 'figure.pinned' : 'figure.pin')}
                </button>
              </>}
            </div>
            {'error' in row && row.error && <div className="ocean-error-box">{row.error}</div>}
            {run && <>
              <div className="ocean-mono ocean-muted" title={run.primaryDatasetPath || ''}>{run.primaryDatasetPath?.split(/[\\/]/).pop()}</div>
              {run.warnings.map((w, i) => <div key={i} className="ocean-warning-box">{w}</div>)}
              <div className="ocean-row">
                {Object.entries(run.artifactUrls).map(([key,url]) => <a className="ocean-btn ocean-btn-sm" key={key} href={url} download>{key}</a>)}
              </div>
              <details><summary>{t('live.detail')} · {run.runId}</summary>
                <pre>{JSON.stringify({ ...run.summary, parameters: run.params, manifest: run.manifestPath }, null, 2)}</pre>
              </details>
            </>}
          </div>;
        })}
      </div>}
    </section>
  );
}
