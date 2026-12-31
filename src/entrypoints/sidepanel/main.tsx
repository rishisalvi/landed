import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ask, PageInfo } from '@/engine/messages';
import { loadRun, runKey, type Row, type RunState } from '@/engine/state';
import { loadProfile, loadResumeFile, TRANSCRIPT_ID } from '@/profile/store';
import { loadKey } from '@/ai/settings';
import { progress } from '@/tracker/xp';
import type { ResumeData, ResumeEntry } from '@/profile/schema';
import { jobMatch } from '@/profile/jobmatch';
import { sensitivityOf } from '@/rules/fields';
import { tokens } from '@/rules/normalize';
import { Icon, Logo, type IconName } from '../options/icons';
import { openShortcuts, ShortcutKeys, useShortcut } from '../options/ui';
import '../options/style.css';
import './panel.css';
import '../options/y2k.css';
import { DRAFT_ALL, DraftBox, draftable, optionalSkip } from './DraftBox';
import { findDuplicate, loadApplications, type Application } from '@/tracker/log';

// ?tab=<id> pins the panel to a tab when it is opened as a page (e2e tests open it in its own tab).
const pinned = Number(new URLSearchParams(location.search).get('tab')) || undefined;
const activeTab = async () => pinned ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;

type Check = { name: string; ok: boolean | null; note: string };

// Everything Landed leans on, checked only when the Connections list is opened (nothing runs in the background).
async function connections(tabId: number | undefined, resumeId: string): Promise<Check[]> {
  const okReply = (r: Promise<{ ok: boolean }>) => r.then((x) => x.ok, () => false);
  const [worker, page, profile, files, key, gmail] = await Promise.all([
    okReply(ask({ type: 'hello', from: 'sidepanel' })),
    tabId === undefined ? Promise.resolve(false) : okReply(ask({ type: 'hello/tab', tabId })),
    loadProfile().catch(() => null),
    browser.storage.local.get([`resumeFile:${resumeId}`, `resumeFile:${TRANSCRIPT_ID}`]),
    loadKey().catch(() => ''),
    ask({ type: 'gmail/check' }).then((r) => r as { gmail?: string; accounts?: string[] }, () => ({ gmail: 'none', accounts: [] })),
  ]);
  const v = (ok: boolean, yes: string, no: string, optional = false): Pick<Check, 'ok' | 'note'> => ({ ok: ok ? true : optional ? null : false, note: ok ? yes : no });
  return [
    { name: 'Internet', ...v(navigator.onLine, 'Online', 'Offline: Claude and Gmail codes won’t work') },
    { name: 'Landed', ...v(worker, 'Running', 'Not responding: reload it at chrome://extensions') },
    { name: 'This page', ...v(page, 'Connected', 'Not connected: reload the page') },
    { name: 'Profile', ...v(!!profile?.contact?.email, 'Loaded', 'Missing: Settings → Import / export') },
    { name: 'Resume PDF', ...v(!!resumeId && !!files[`resumeFile:${resumeId}`], 'Attached', 'Not attached: Settings → Resumes') },
    { name: 'Transcript', ...v(!!files[`resumeFile:${TRANSCRIPT_ID}`], 'Attached', 'None (optional): Settings → Resumes', true) },
    { name: 'Claude API', ...v(!!key, 'Key saved', 'No key (optional): Settings → Claude', true) },
    { name: 'Gmail codes', ...v(!!gmail.gmail && gmail.gmail !== 'none',
      gmail.gmail === 'feed' ? `Signed in${gmail.accounts?.length ? ` (${gmail.accounts.join(', ')})` : ''}` : 'Gmail tab open',
      'Not signed in (optional): sign in to Gmail in Chrome', true) },
  ];
}

// A bug report for a page Landed can't fill: its layout, sealed components opened, nothing I typed. To my clipboard only.
function CopyStructure({ tabId }: { tabId: number }) {
  const [done, setDone] = useState('');
  const copy = async () => {
    try {
      const text = String(await browser.tabs.sendMessage(tabId, { type: 'page/structure' }, { frameId: 0 }));
      await navigator.clipboard.writeText(text);
      setDone('Copied. Paste it to whoever is fixing Landed.');
    } catch { setDone('Couldn’t read this page. Reload it and try again.'); }
  };
  return (
    <p className="muted">
      <button type="button" className="link" onClick={() => void copy()}>Copy page structure</button> for a bug report. Use it before filling: it leaves out what you typed in boxes, but not choices shown as text. {done}
    </p>
  );
}

// When Landed doesn't see the form: load the script into every frame again, open an application embedded
// in an iframe (an ATS board on a company page) as the page itself, then start filling whatever is there.
function ForceDetect({ tabId, start }: { tabId: number; start: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const force = async () => {
    const bad = await loadScript(tabId);
    if (bad) return setNote(bad);
    const url = String(await browser.tabs.sendMessage(tabId, { type: 'page/embed' }, { frameId: 0 }).catch(() => '') ?? '');
    if (url) {
      setNote('Opening the embedded application form…');
      await new Promise<void>((done) => {
        const on = (id: number, c: { status?: string }) => id === tabId && c.status === 'complete' && (browser.tabs.onUpdated.removeListener(on), done());
        browser.tabs.onUpdated.addListener(on);
        void browser.tabs.update(tabId, { url });
      });
    }
    setNote('');
    await start();
  };
  return (
    <p className="muted">
      <button type="button" className="link" onClick={() => void force()}>Force detect</button> if Landed doesn’t see the form: it scans every frame and opens an embedded application as its own page. {note}
    </p>
  );
}

// Job tools: how my resume covers the skills this job names (worked out here, nothing sent), and Claude
// drafts to copy (sent only when I click Draft; never typed into a page or sent anywhere).
const WRITING = [['cover_letter', 'Cover letter'], ['follow_up', 'Follow-up email'], ['referral', 'Referral request']] as const;
function JobTools({ tabId, page, resume }: { tabId: number; page: PageInfo; resume?: ResumeData }) {
  const [tool, setTool] = useState('');
  const m = resume && page.job.description ? jobMatch(page.job.description, resume, page.job.company) : null;
  const company = page.job.company?.trim();
  return (
    <details className="card tools">
      <summary>Job tools{m ? ` · ${m.score}% skill match` : ''}</summary>
      {m ? (
        <>
          <p><b>{m.found.length} of {m.found.length + m.missing.length}</b> skills this job names are on your resume{m.found.length ? `: ${m.found.join(', ')}` : ''}.</p>
          {m.missing.length > 0 && <p className="muted">Not on your resume: {m.missing.join(', ')}. Add one only if you really have it.</p>}
        </>
      ) : <p className="muted">No job description on this page to compare with your resume.</p>}
      <p className="muted">Drafts from your own facts, to copy. Check every line before you send one.</p>
      <div className="actions">
        {WRITING.map(([k, label]) => (
          <button type="button" key={k} aria-pressed={tool === k} onClick={() => setTool(tool === k ? '' : k)}>{label}</button>
        ))}
      </div>
      {tool && <DraftBox key={tool} row={{ key: `tool:${tool}`, label: WRITING.find(([k]) => k === tool)![1] }} tabId={tabId} copyOnly />}
      {company && (
        <p className="muted">
          <a href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(company)}`} target="_blank" rel="noreferrer">Find people at {company} on LinkedIn</a> to ask for a referral.
        </p>
      )}
    </details>
  );
}

// The saved file itself (the one uploaded), opened in a new tab to check.
async function openUploaded(id: string) {
  const file = await loadResumeFile(id);
  if (file) await browser.tabs.create({ url: URL.createObjectURL(file) });
}

// What went into each upload box on this application, by file name (as stored: never renamed) and saved resume.
function Uploaded({ run, resumes }: { run: RunState | null; resumes: ResumeEntry[] }) {
  const ups = (run?.rows ?? []).filter((r) => r.type === 'file' && (r.status === 'filled' || r.status === 'review') && r.value);
  if (!ups.length) return null;
  const label = resumes.find((r) => r.id === run?.resumeId)?.label;
  return (
    <div className="uploaded" aria-label="Uploaded here">
      <b>Uploaded here</b>
      <ul className="checks">
        {ups.map((r) => (
          <li key={r.key} className="ok">
            <span className="mark" aria-hidden>✓</span>
            <span><button type="button" className="link" title="Open the uploaded file in a new tab" onClick={() => void openUploaded(r.field === 'transcript_file' ? TRANSCRIPT_ID : run!.resumeId)}><b>{r.value}</b></button> <span className="muted">{r.field === 'transcript_file' ? 'transcript' : `resume${label ? ` “${label}”` : ''}`} · step {r.step}{r.status === 'review' ? ' · check it' : ''}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Connections({ tabId, resumeId }: { tabId: number | undefined; resumeId: string }) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const run = () => (setChecks(null), void connections(tabId, resumeId).then(setChecks));
  const bad = checks?.filter((c) => c.ok === false).length ?? 0;
  return (
    <details onToggle={(e) => (e.currentTarget.open && !checks ? run() : undefined)}>
      <summary>Connections{checks && (bad ? ` · ${bad} need${bad === 1 ? 's' : ''} you` : ' · all good')}</summary>
      {checks ? (
        <ul className="checks">
          {checks.map((c) => (
            <li key={c.name} className={c.ok ? 'ok' : c.ok === false ? 'bad' : 'opt'}>
              <span className="mark" aria-hidden>{c.ok ? '✓' : c.ok === false ? '✗' : '–'}</span>
              <b>{c.name}</b> <span className="muted">{c.note}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Checking…</p>}
      <button type="button" className="link" onClick={run}>Check again</button>
    </details>
  );
}

// Every site is granted at install (SPEC §7). A tab opened before Landed was installed or reloaded has no
// script yet: add it. Pages no extension may touch (chrome://, the Web Store, PDFs) fail here.
async function loadScript(tabId: number): Promise<string> {
  try {
    await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['/content-scripts/content.js'] });
    return '';
  } catch {
    return 'Landed can’t run on this page (browser pages, the Web Store and PDFs are off limits). Open the application itself.';
  }
}

async function pageInfo(tabId: number, retry = true): Promise<PageInfo | null> {
  // Any frame: embedded boards have no top-frame script. Right after a load the script may not be ready yet.
  for (let i = 0; i < 8; i++) {
    try {
      return PageInfo.parse(await browser.tabs.sendMessage(tabId, { type: 'page/info' }));
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return retry && !(await loadScript(tabId)) ? pageInfo(tabId, false) : null;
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

const GROUP_ICON: Record<string, IconName> = { 'Needs you': 'alert', 'Check these': 'info', Filled: 'checkCircle', Skipped: 'stop' };
const GROUPS: { title: string; tone: string; hint: string; has: (r: Row) => boolean }[] = [
  { title: 'Needs you', tone: 'bad', hint: 'Fill these yourself, or type a value here.', has: (r) => r.status === 'needs_user' || r.status === 'failed' || r.status === 'ask' || !!r.flag },
  { title: 'Check these', tone: 'warn', hint: 'Filled, but worth a second look.', has: (r) => r.status === 'review' || (!!r.ai && r.status === 'filled') },
  { title: 'Filled', tone: 'good', hint: 'Filled from your profile.', has: (r) => r.status === 'filled' && !r.ai },
  { title: 'Skipped', tone: 'quiet', hint: 'Left alone: already answered, optional, or no saved value. You can still fill optional ones here.', has: (r) => r.status === 'skipped' && !r.flag },
];

function RowView({ row, tabId, tone }: { row: Row; tabId: number; tone?: string }) {
  const [draft, setDraft] = useState(row.suggested ?? '');
  const focus = () => void browser.tabs.sendMessage(tabId, { type: 'page/focus', id: row.fieldId }, { frameId: row.frameId }).catch(() => {});
  const leftToMe = !!row.field && sensitivityOf(row.field) === 'left_to_you';
  const canType = !leftToMe && (row.status === 'ask' || row.status === 'needs_user' || row.status === 'failed' || !!row.flag || optionalSkip(row)) && !['file', 'checkbox', 'multiselect'].includes(row.type);
  return (
    <li className={`row ${tone ?? ''}`}>
      <div className="row-head">
        <button type="button" className="link label" onClick={focus} title="Show this field on the page">
          {row.label || '(no label)'}
        </button>
        {row.field && (
          <select
            className="rule"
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
      </div>
      {row.value && <span className="val">{row.value}{row.ai ? <span className="tag">Claude</span> : null}</span>}
      <span className="why">
        {row.status === 'failed' ? 'Did not stick: ' : ''}
        {row.reason}
        {row.confidence !== undefined && row.field && (row.status === 'filled' || row.status === 'review') ? ` · ${Math.round(row.confidence * 100)}% sure` : ''}
      </span>
      {draftable(row) && <DraftBox row={row} tabId={tabId} />}
      {canType && (
        <form className="inline" onSubmit={(e) => (e.preventDefault(), void ask({ type: 'run/fillOne', tabId, key: row.key, value: draft }))}>
          <input aria-label={`Value for ${row.label}`} placeholder="Type a value…" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" disabled={!draft.trim()}>Fill</button>
        </form>
      )}
    </li>
  );
}

// Level, XP and streak from my application log (src/tracker/xp.ts); updates as I apply.
function PlayerBar() {
  const [apps, setApps] = useState<Application[]>([]);
  useEffect(() => {
    const load = () => void loadApplications().then(setApps).catch(() => {});
    load();
    const on = (c: Record<string, unknown>) => 'applications' in c && load();
    browser.storage.local.onChanged.addListener(on);
    return () => browser.storage.local.onChanged.removeListener(on);
  }, []);
  const p = progress(apps, new Date().toLocaleDateString('en-CA'));
  const filled = Math.round((p.into / p.need) * 10);
  return (
    <div className="player" title={p.next ? `Next badge: ${p.next.name}, ${p.next.left} more application${p.next.left === 1 ? '' : 's'}` : 'Every badge earned'}>
      <span className="lv">LV {p.level}</span>
      <span className="xpbar" role="progressbar" aria-label="XP to next level" aria-valuemin={0} aria-valuemax={p.need} aria-valuenow={p.into}>
        {Array.from({ length: 10 }, (_, i) => <i key={i} className={i < filled ? 'on' : ''} />)}
      </span>
      <span className="muted">{p.into}/{p.need} XP</span>
      {p.streak > 0 && <span className="streak">{p.streak}d streak</span>}
    </div>
  );
}

// This page as a quest: answered fields out of the ones that count (skipped ones don't).
function QuestBar({ rows }: { rows: Row[] }) {
  const counted = rows.filter((r) => r.status !== 'skipped' || r.flag);
  const done = counted.filter((r) => (r.status === 'filled' || r.status === 'review') && !r.flag).length;
  if (!counted.length) return null;
  const n = Math.min(counted.length, 20);
  const on = Math.round((done / counted.length) * n);
  return (
    <div className="quest">
      <span className="lv">Quest</span>
      <span className="xpbar" role="progressbar" aria-label="Fields answered" aria-valuemin={0} aria-valuemax={counted.length} aria-valuenow={done}>
        {Array.from({ length: n }, (_, i) => <i key={i} className={i < on ? 'on' : ''} />)}
      </span>
      <span className="muted">{done}/{counted.length}</span>
    </div>
  );
}

function Status({ run }: { run: RunState }) {
  const step = Math.max(run.steps.length, 1);
  if (run.appliedId) return <div className="banner good"><Icon name="checkCircle" size={18} /><div><strong>Recorded as applied.</strong> See Settings → Tracker.</div></div>;
  switch (run.status) {
    case 'running':
      return <div className="banner info"><span className="spin" aria-hidden="true" /><div><strong>Filling step {step}…</strong> You can keep typing: fields you’re in are left to you.</div></div>;
    case 'review':
      return (
        <div className="banner good">
          <Icon name="checkCircle" size={18} />
          <div>
            <span className="stage">Stage clear</span>
            <h2 className="ready">Ready for your review</h2>
            <p>Check every value below and on the page, then submit it yourself. Landed never submits. Mark it applied for +100 XP.</p>
          </div>
        </div>
      );
    case 'done':
      return <div className="banner info"><Icon name="checkCircle" size={18} /><div><strong>Filled this page.</strong> Landed couldn’t find a Next or Submit button here. Press the page’s own button when you’re ready, and it carries on on the next page.</div></div>;
    case 'paused':
      return <div className="banner warn" role="alert"><Icon name="pause" size={18} /><div><strong>Paused.</strong> {run.pause?.detail ?? ''}</div></div>;
    case 'stopped':
      return <div className="banner quiet"><Icon name="stop" size={18} /><div><strong>Stopped.</strong> Nothing else will be filled.</div></div>;
    default:
      return <div className="banner bad" role="alert"><Icon name="xCircle" size={18} /><div><strong>Something went wrong.</strong> {run.error}</div></div>;
  }
}

function App() {
  const [tabId, setTabId] = useState<number>();
  const [page, setPage] = useState<PageInfo | null>(null);
  const [resumes, setResumes] = useState<ResumeEntry[]>([]);
  const [hasProfile, setHasProfile] = useState(true);
  const [outlines, setOutlines] = useState(true);
  const shortcut = useShortcut();
  useEffect(() => void browser.storage.local.get('showOutlines').then((r) => setOutlines(r.showOutlines !== false)), []);
  const [resumeId, setResumeId] = useState('');
  // Whether the picked resume has its file stored: without it, uploads can only be left to me.
  const [hasFile, setHasFile] = useState<boolean | null>(null);
  useEffect(() => {
    if (!resumeId) return;
    const k = `resumeFile:${resumeId}`;
    void browser.storage.local.get(k).then((r) => setHasFile(!!r[k]));
    // Only this file's own changes: reading it again on every save would copy the whole PDF each time.
    const on = (c: Record<string, { newValue?: unknown }>) => k in c && setHasFile(c[k]!.newValue !== undefined);
    browser.storage.local.onChanged.addListener(on);
    return () => browser.storage.local.onChanged.removeListener(on);
  }, [resumeId]);
  const [run, setRun] = useState<RunState | null>(null);
  const [error, setError] = useState('');
  const [dup, setDup] = useState<Application | undefined>();

  useEffect(() => {
    let latest = 0; // a slow look at the last page must not overwrite a newer one
    const load = async () => {
      const seq = ++latest;
      const id = await activeTab();
      setTabId(id);
      const profile = await loadProfile().catch(() => null);
      setHasProfile(!!profile?.contact?.email);
      setResumes(profile?.resumes ?? []);
      if (id === undefined) return;
      const [p, r] = await Promise.all([pageInfo(id), loadRun(id)]);
      if (seq !== latest) return;
      setPage(p);
      setDup(p ? findDuplicate(await loadApplications(), { url: p.url, company: p.job.company, role: p.job.role }) : undefined);
      setResumeId(r?.resumeId ?? pickResume(profile?.resumes ?? [], p)); // the run itself is set by the listener below, so a stale read can't win
    };
    void load();
    // Several events land together (a tab switch, a URL change, then "complete"; single-page sites change the URL
    // often): one look after they settle.
    let soon: ReturnType<typeof setTimeout> | undefined;
    const onTab = () => (clearTimeout(soon), (soon = setTimeout(() => void load(), 150)));
    // The same tab loading another page (Apply, the next site, a reload) needs a fresh look too.
    const onUpdated = (id: number, change: { status?: string; url?: string }) => {
      if ((change.status === 'complete' || change.url) && (pinned ?? id) === id) void activeTab().then((a) => void (a === id && onTab()));
    };
    browser.tabs.onActivated.addListener(onTab);
    browser.tabs.onUpdated.addListener(onUpdated);
    addEventListener('focus', onTab); // back from Options: pick up a newly saved resume
    return () => (clearTimeout(soon), browser.tabs.onActivated.removeListener(onTab), browser.tabs.onUpdated.removeListener(onUpdated), removeEventListener('focus', onTab));
  }, []);

  useEffect(() => {
    if (tabId === undefined) return;
    const k = runKey(tabId);
    const onChange = (changes: Record<string, { newValue?: unknown }>) => {
      if (k in changes) setRun((changes[k]!.newValue as RunState | undefined) ?? null);
    };
    browser.storage.session.onChanged.addListener(onChange);
    void loadRun(tabId).then(setRun); // catch a change made between the first read and this listener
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
  // Coloured outlines on the page, on or off for every tab (remembered).
  const toggleOutlines = async () => {
    const on = !outlines;
    setOutlines(on);
    await browser.storage.local.set({ showOutlines: on });
    if (tabId === undefined) return;
    if (on) void ask({ type: 'run/marks', tabId });
    else void browser.tabs.sendMessage(tabId, { type: 'page/clear' }).catch(() => {});
  };
  const settings = () => void browser.runtime.openOptionsPage();

  const running = run?.status === 'running';
  const paused = run?.status === 'paused';
  const ready = !!page && !!resumeId;
  const finished = run && !run.appliedId && (run.status === 'review' || run.status === 'done');
  const counts = run ? GROUPS.map((g) => ({ ...g, n: run.rows.filter(g.has).length })) : [];
  return (
    <main className="panel">
      <header className="top">
        <h1><Logo /> Landed</h1>
        <button type="button" className="ghost icon-btn" onClick={settings} title="Profile, resumes, rules, Claude, tracker"><Icon name="gear" /> Settings</button>
      </header>
      <PlayerBar />

      {page ? (
        <section className="job card">
          <span className="eyebrow"><Icon name="briefcase" size={13} /> {page.job.company ?? 'This application'}</span>
          <strong className="role">{page.job.role ?? 'Application'}</strong>
          <span className="site">{page.ats === 'generic' ? 'Unknown site: stricter matching' : `${page.ats[0]!.toUpperCase()}${page.ats.slice(1)}`}</span>
        </section>
      ) : null}
      {page && tabId !== undefined ? (
        <JobTools tabId={tabId} page={page} resume={resumes.find((r) => r.id === resumeId)?.resume} />
      ) : null}
      {page ? null : (
        <section className="card empty">
          <strong>Landed can’t read this page</strong>
          <p className="muted">Browser pages, the Web Store and PDFs are off limits. Open the job application, or reload this page and try again.</p>
          {tabId !== undefined && (
            <button type="button" className="primary" onClick={() => void pageInfo(tabId).then(setPage)}>
              Try again
            </button>
          )}
        </section>
      )}

      {(!hasProfile || resumes.length === 0) && (
        <section className="card setup">
          <strong>Finish setup to start filling</strong>
          <ol className="steps">
            <li className={hasProfile ? 'done' : ''}>{hasProfile && <Icon name="check" size={14} />} Add your profile <span className="muted">(Settings → Import / export → Import profile.yaml)</span></li>
            <li className={resumes.length ? 'done' : ''}>{resumes.length > 0 && <Icon name="check" size={14} />} Add a resume <span className="muted">(Settings → Resumes, then attach the PDF)</span></li>
          </ol>
          <button type="button" className="primary" onClick={settings}>Open settings</button>
        </section>
      )}

      {resumes.length > 0 && (
        <label className="field">
          <span className="label">Resume</span>
          <select value={resumeId} onChange={(e) => setResumeId(e.target.value)} disabled={running}>
            {resumes.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
      )}
      {resumeId && hasFile === false && (
        <p className="banner warn" role="alert">
          <Icon name="alert" />
          <span><b>This resume has no PDF attached, so it can’t be uploaded.</b> In Settings → Resumes, attach the file to “{resumes.find((r) => r.id === resumeId)?.label}”.</span>
        </p>
      )}

      <div className="actions">
        {paused ? (
          <button type="button" className="primary big" onClick={resume}><Icon name="bolt" /> Resume</button>
        ) : (
          <button type="button" className="primary big" onClick={() => void start()} disabled={!ready || running}>
            {running ? <><span className="spin" aria-hidden="true" /> Filling…</> : <><Icon name="bolt" /> Fill this page</>}
          </button>
        )}
        <div className="secondary">
          {paused ? (
            <button type="button" onClick={() => void start()} disabled={!ready} title="Start again on the current page">Fill this page</button>
          ) : (
            <button type="button" onClick={pauseRun} disabled={!running}>Pause</button>
          )}
          <button type="button" onClick={stop} disabled={!running && !paused}>Stop</button>
          <button type="button" onClick={() => void toggleOutlines()} aria-pressed={!outlines} title="The coloured boxes Landed draws around fields">{outlines ? 'Hide outlines' : 'Show outlines'}</button>
        </div>
        <p className="muted hint">
          {shortcut ? <><ShortcutKeys value={shortcut} /> turns Landed off and on in this tab.</> : <>No on/off key is set.</>}{' '}
          <button type="button" className="link" onClick={openShortcuts}>Change key</button>
        </p>
        {!ready && !running && page && <p className="muted hint">{resumes.length ? 'Pick a resume to start.' : 'Add a resume in Settings to start.'}</p>}
      </div>

      {dup && !run?.appliedId && (
        <p role="alert" className="banner warn">
          You already applied to {dup.role || 'this job'}{dup.company ? ` at ${dup.company}` : ''} on {dup.date} ({dup.status}).
        </p>
      )}
      {error && <p role="alert" className="banner bad">{error}</p>}

      {run && (
        <section aria-live="polite" className="results">
          <Status run={run} />
          {finished && (
            <button type="button" className="big" onClick={() => tabId !== undefined && void ask({ type: 'tracker/mark', tabId }).then((r) => !r.ok && setError(String(r.error)))}>
              <Icon name="clipboard" /> Mark as applied
            </button>
          )}
          {run.rows.length > 0 && <QuestBar rows={run.rows} />}
          {run.rows.length > 0 && (
            <div className="chips">
              {counts.map((c) => <span key={c.title} className={`chip ${c.tone}`}><b>{c.n}</b> {c.title.toLowerCase()}</span>)}
            </div>
          )}
          {tabId !== undefined && counts.map((g) =>
            g.n ? (
              <details key={g.title} className={`group ${g.tone}`} open={g.title !== 'Skipped'}>
                <summary><Icon name={GROUP_ICON[g.title] ?? 'info'} /> {g.title} <span className="count">{g.n}</span></summary>
                <p className="muted hint">{g.hint}</p>
                {g.title === 'Needs you' && run.rows.filter(g.has).some(draftable) && (
                  <button type="button" onClick={() => dispatchEvent(new Event(DRAFT_ALL))}>Draft all with Claude</button>
                )}
                <ul>{run.rows.filter(g.has).map((r) => <RowView key={r.key} row={r} tabId={tabId} tone={g.tone} />)}</ul>
              </details>
            ) : null,
          )}
          {(run.status === 'review' || run.status === 'done') && run.steps.length > 1 && tabId !== undefined && (
            <details className="group quiet">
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
        <Connections tabId={tabId} resumeId={resumeId} />
        {tabId !== undefined && <ForceDetect tabId={tabId} start={start} />}
        {tabId !== undefined && <CopyStructure tabId={tabId} />}
        <Uploaded run={run} resumes={resumes} />
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
