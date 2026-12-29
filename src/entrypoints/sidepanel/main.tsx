import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ask, describeReply as describe, PageInfo } from '@/engine/messages';
import { loadRun, runKey, type Row, type RunState } from '@/engine/state';
import { loadProfile } from '@/profile/store';
import type { ResumeEntry } from '@/profile/schema';
import { sensitivityOf } from '@/rules/fields';
import { tokens } from '@/rules/normalize';
import '../options/style.css';
import './panel.css';
import { DRAFT_ALL, DraftBox, draftable } from './DraftBox';
import { findDuplicate, loadApplications, type Application } from '@/tracker/log';

// ?tab=<id> pins the panel to a tab when it is opened as a page (e2e tests open it in its own tab).
const pinned = Number(new URLSearchParams(location.search).get('tab')) || undefined;
const activeTab = async () => pinned ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;

async function greet(tabId: number | undefined): Promise<string[]> {
  const worker = describe(await ask({ type: 'hello', from: 'sidepanel' }));
  return [worker, tabId === undefined ? 'No active tab' : describe(await ask({ type: 'hello/tab', tabId }))];
}

// Unknown site: ask for that one origin, on my click (SPEC §7). Both prompts come from this click.
async function allowSite(tabId: number): Promise<string> {
  if (!(await browser.permissions.contains({ permissions: ['tabs'] })) && !(await browser.permissions.request({ permissions: ['tabs'] })))
    return 'AutoApply needs to read this tab\'s address to ask for access to this one site.';
  const url = (await browser.tabs.get(tabId)).url;
  if (!url || !/^https?:/.test(url)) return 'AutoApply only works on web pages (http or https).';
  const origin = new URL(url).origin;
  if (!(await browser.permissions.request({ origins: [`${origin}/*`] }))) return `Access to ${origin} was not granted.`;
  const r = await ask({ type: 'site/enable', tabId, origin });
  return r.ok ? '' : String(r.error);
}

async function pageInfo(tabId: number) {
  try {
    return PageInfo.parse(await browser.tabs.sendMessage(tabId, { type: 'page/info' })); // any frame: embedded boards have no top-frame script
  } catch {
    return null;
  }
}

// Preselect the resume whose keywords best overlap the job title and description.
export function pickResume(resumes: ResumeEntry[], page: PageInfo | null): string {
  const words = new Set(tokens(`${page?.job.role ?? ''} ${page?.job.description ?? ''}`));
  let best = resumes[0]?.id ?? '';
  let score = 0;
  for (const r of resumes) {
    const s = r.keywords.filter((k) => tokens(k).every((t) => words.has(t))).length;
    if (s > score) [best, score] = [r.id, s];
  }
  return best;
}

const GROUPS: { title: string; icon: string; has: (r: Row) => boolean }[] = [
  { title: 'Needs you', icon: '✕', has: (r) => r.status === 'needs_user' || r.status === 'failed' || r.status === 'ask' || !!r.flag },
  { title: 'Check these', icon: '!', has: (r) => r.status === 'review' || (!!r.ai && r.status === 'filled') },
  { title: 'Filled', icon: '✓', has: (r) => r.status === 'filled' && !r.ai },
  { title: 'Skipped', icon: '–', has: (r) => r.status === 'skipped' && !r.flag },
];

function RowView({ row, tabId }: { row: Row; tabId: number }) {
  const [draft, setDraft] = useState(row.suggested ?? '');
  const focus = () => void browser.tabs.sendMessage(tabId, { type: 'page/focus', id: row.fieldId }, { frameId: row.frameId }).catch(() => {});
  const leftToMe = !!row.field && sensitivityOf(row.field) === 'left_to_you';
  const canType = !leftToMe && (row.status === 'ask' || row.status === 'needs_user' || row.status === 'failed' || !!row.flag) && !['file', 'checkbox', 'multiselect'].includes(row.type);
  return (
    <li className="row">
      <button type="button" className="link" onClick={focus} title="Scroll to this field">
        {row.label || '(no label)'}
      </button>
      {row.value && <span className="val">{row.value}{row.ai ? ' (written by Claude)' : ''}</span>}
      <span className="why">
        {row.status === 'failed' ? 'Did not stick: ' : ''}
        {row.reason}
        {row.confidence !== undefined && row.field ? ` (${row.field}, ${Math.round(row.confidence * 100)}%)` : ''}
      </span>
      {draftable(row) && <DraftBox row={row} tabId={tabId} />}
      {canType && (
        <form className="inline" onSubmit={(e) => (e.preventDefault(), void ask({ type: 'run/fillOne', tabId, key: row.key, value: draft }))}>
          <input aria-label={`Value for ${row.label}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" disabled={!draft.trim()}>Fill</button>
        </form>
      )}
      {row.field && (
        <select
          aria-label={`Rule for ${row.label}`}
          value=""
          onChange={(e) => void ask({ type: 'run/rule', tabId, key: row.key, action: e.target.value as 'always' | 'never' | 'once' })}
        >
          <option value="">Rule…</option>
          <option value="always">Always fill this</option>
          <option value="never">Never fill this</option>
          <option value="once">Fill only this time</option>
        </select>
      )}
    </li>
  );
}

function App() {
  const [tabId, setTabId] = useState<number>();
  const [page, setPage] = useState<PageInfo | null>(null);
  const [resumes, setResumes] = useState<ResumeEntry[]>([]);
  const [resumeId, setResumeId] = useState('');
  const [run, setRun] = useState<RunState | null>(null);
  const [hello, setHello] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [dup, setDup] = useState<Application | undefined>();

  useEffect(() => {
    const load = async () => {
      const id = await activeTab();
      setTabId(id);
      void greet(id).then(setHello);
      if (id === undefined) return;
      const [p, profile, r] = await Promise.all([pageInfo(id), loadProfile().catch(() => null), loadRun(id)]);
      setPage(p);
      setDup(p ? findDuplicate(await loadApplications(), { url: p.url, company: p.job.company, role: p.job.role }) : undefined);
      setResumes(profile?.resumes ?? []);
      setResumeId(r?.resumeId ?? pickResume(profile?.resumes ?? [], p));
      setRun(r);
    };
    void load();
    const onTab = () => void load();
    browser.tabs.onActivated.addListener(onTab);
    return () => browser.tabs.onActivated.removeListener(onTab);
  }, []);

  useEffect(() => {
    if (tabId === undefined) return;
    const k = runKey(tabId);
    const onChange = (changes: Record<string, { newValue?: unknown }>) => {
      if (k in changes) setRun((changes[k]!.newValue as RunState | undefined) ?? null);
    };
    browser.storage.session.onChanged.addListener(onChange);
    return () => browser.storage.session.onChanged.removeListener(onChange);
  }, [tabId]);

  const start = async () => {
    if (tabId === undefined) return;
    setError('');
    const r = await ask({ type: 'run/start', tabId, resumeId });
    if (!r.ok) setError(r.error);
  };
  const stop = () => tabId !== undefined && void ask({ type: 'run/stop', tabId });
  const pauseRun = () => tabId !== undefined && void ask({ type: 'run/pause', tabId });
  const resume = () => tabId !== undefined && void ask({ type: 'run/resume', tabId });
  const clear = () => tabId !== undefined && void browser.tabs.sendMessage(tabId, { type: 'page/clear' }).catch(() => {});
  const sayHello = () => void greet(tabId).then(setHello);

  const running = run?.status === 'running';
  return (
    <main className="panel">
      <h1>AutoApply</h1>
      {page ? (
        <p className="job">
          <strong>{page.job.role ?? 'Application'}</strong>
          {page.job.company ? ` at ${page.job.company}` : ''} <span className="muted">({page.ats})</span>
        </p>
      ) : (
        <>
          <p className="muted">AutoApply is not running on this page. If it is a job application on another site, allow AutoApply on that site only.</p>
          {tabId !== undefined && (
            <button
              type="button"
              onClick={() =>
                void allowSite(tabId).then(async (err) => {
                  setError(err);
                  if (!err) setPage(await pageInfo(tabId));
                })
              }
            >
              Allow on this site
            </button>
          )}
        </>
      )}
      <label>
        Resume{' '}
        <select value={resumeId} onChange={(e) => setResumeId(e.target.value)} disabled={running}>
          {resumes.length === 0 && <option value="">No resumes saved</option>}
          {resumes.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </label>
      <div className="actions">
        <button type="button" onClick={() => void start()} disabled={!page || !resumeId || running}>Fill this page</button>
        {run?.status === 'paused' ? (
          <button type="button" onClick={resume}>Resume</button>
        ) : (
          <button type="button" onClick={pauseRun} disabled={!running}>Pause</button>
        )}
        <button type="button" onClick={stop} disabled={!running && run?.status !== 'paused'}>Stop</button>
        <button type="button" onClick={clear}>Clear outlines</button>
        {run && !run.appliedId && (run.status === 'review' || run.status === 'done') && (
          <button type="button" onClick={() => tabId !== undefined && void ask({ type: 'tracker/mark', tabId }).then((r) => !r.ok && setError(String(r.error)))}>
            Mark as applied
          </button>
        )}
      </div>
      {dup && !run?.appliedId && (
        <p role="alert" className="pause">
          ! You already applied to {dup.role || 'this job'}{dup.company ? ` at ${dup.company}` : ''} on {dup.date} ({dup.status}).
        </p>
      )}
      {error && <p role="alert" className="err">{error}</p>}
      {run && (
        <section aria-live="polite">
          {run.status === 'review' ? (
            <h2 className="ready">Ready for your review</h2>
          ) : run.appliedId ? (
            <p className="ready">✓ Recorded as applied. See Options → Tracker.</p>
          ) : (
            <p className="muted">
              {running ? `Filling step ${Math.max(run.steps.length, 1)}…` : run.status === 'done' ? 'Done. Review the page, then submit it yourself.' : run.status === 'stopped' ? 'Stopped.' : run.status === 'paused' ? 'Paused.' : `Error: ${run.error}`}
            </p>
          )}
          {run.status === 'paused' && run.pause && <p role="alert" className="pause">{run.pause.detail}</p>}
          {run.status === 'review' && <p className="muted">Check every value below and on the page, then submit it yourself. I never submit.</p>}
          {tabId !== undefined && GROUPS.map((g) => {
            const rows = run.rows.filter(g.has);
            return rows.length ? (
              <details key={g.title} open={g.title !== 'Skipped'}>
                <summary><span aria-hidden="true">{g.icon}</span> {g.title} ({rows.length})</summary>
                {g.title === 'Needs you' && rows.some(draftable) && (
                  <button type="button" onClick={() => dispatchEvent(new Event(DRAFT_ALL))}>Draft all with Claude</button>
                )}
                <ul>{rows.map((r) => <RowView key={r.key} row={r} tabId={tabId} />)}</ul>
              </details>
            ) : null;
          })}
          {(run.status === 'review' || run.status === 'done') && run.steps.length > 1 && tabId !== undefined && (
            <details>
              <summary>All values by step</summary>
              {run.steps.map((st, i) => (
                <section key={st.fingerprint}>
                  <h3>Step {i + 1}: {st.title}</h3>
                  <ul>{run.rows.filter((r) => r.step === i + 1).map((r) => <RowView key={r.key} row={r} tabId={tabId} />)}</ul>
                </section>
              ))}
            </details>
          )}
        </section>
      )}
      <footer>
        <button type="button" className="link" onClick={sayHello}>Say hello</button>
        <ul>{hello.map((l) => <li key={l}>{l}</li>)}</ul>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
