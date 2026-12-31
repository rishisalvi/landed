import { useEffect, useState } from 'react';
import { loadApplications, saveApplications, STATUSES, toCsv, type Application } from '@/tracker/log';
import { BADGE_LIST, progress } from '@/tracker/xp';
import { Icon } from './icons';

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

// The application log: search, edit status and notes, see the answers given, export CSV.
export function TrackerTab() {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Application['status'] | ''>('');
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void loadApplications().then(setApps, () => setError('The application log could not be read. Nothing was changed.'));
    const on = (c: Record<string, unknown>) => 'applications' in c && void loadApplications().then(setApps);
    browser.storage.local.onChanged.addListener(on);
    return () => browser.storage.local.onChanged.removeListener(on);
  }, []);
  if (!apps) return <p role="status">{error || 'Loading…'}</p>;

  const update = (id: string, v: Partial<Application> | null) => {
    const next = v === null ? apps.filter((a) => a.id !== id) : apps.map((a) => (a.id === id ? { ...a, ...v } : a));
    setApps(next);
    void saveApplications(next);
  };
  const needle = q.toLowerCase().trim();
  const shown = apps
    .filter((a) => (!status || a.status === status) && (!needle || [a.company, a.role, a.status, a.url, a.notes, a.ats, a.resumeLabel].join(' ').toLowerCase().includes(needle)))
    .sort((a, b) => b.date.localeCompare(a.date)); // newest first
  const count = (s: Application['status']) => apps.filter((a) => a.status === s).length;
  // One I applied to without Landed: it counts for XP and streaks like the rest.
  const addManual = () => {
    const a: Application = { id: crypto.randomUUID(), company: '', role: '', url: '', date: new Date().toLocaleDateString('en-CA'), ats: '', resumeId: '', resumeLabel: '', answers: [], status: 'applied', notes: '', confirmed: false };
    const next = [a, ...apps];
    setApps(next);
    void saveApplications(next);
    setQ('');
    setStatus('');
    setOpenId(a.id);
  };
  // Typed text is saved when I leave the box, not on every key.
  const text = (a: Application, k: 'company' | 'role' | 'notes' | 'url') => ({
    defaultValue: a[k],
    onBlur: (e: { target: { value: string } }) => e.target.value !== a[k] && update(a.id, { [k]: e.target.value }),
  });
  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(apps)], { type: 'text/csv' }));
    a.download = `applications-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const p = progress(apps, new Date().toLocaleDateString('en-CA'));
  const all = [...BADGE_LIST, { id: 'interview', name: 'Boss fight', at: 0 }, { id: 'offer', name: 'Landed it', at: 0 }];
  return (
    <>
    <fieldset>
      <legend>Level {p.level} · {p.xp} XP{p.streak ? ` · ${p.streak}-day streak` : ''}</legend>
      <div className="badges" aria-label="Badges">
        {all.map((b) => {
          const got = p.badges.some((x) => x.id === b.id);
          const how = b.at ? `${b.at} application${b.at === 1 ? '' : 's'}` : b.id === 'offer' ? 'an offer' : 'an interview';
          return <span key={b.id} className={`badge-pip ${got ? 'got' : 'locked'}`} title={got ? `Earned: ${how}` : `Locked: ${how}`}>{got ? '★' : '☆'} {b.name}</span>;
        })}
      </div>
      <p className="note">100 XP an application, 250 with an interview, 750 with an offer. Change a status below as you hear back.</p>
    </fieldset>
    <fieldset>
      <legend>Applications ({apps.length})</legend>
      <div className="row">
        <label className="wide">
          Search <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, role, notes" />
        </label>
        <button type="button" onClick={addManual}>Add one I applied to elsewhere</button>
        <button type="button" onClick={exportCsv} disabled={!apps.length}>Export CSV</button>
      </div>
      {apps.length > 0 && (
        <div className="chips" role="group" aria-label="Show only">
          <button type="button" aria-pressed={!status} onClick={() => setStatus('')}>All {apps.length}</button>
          {STATUSES.map((s) => <button key={s} type="button" aria-pressed={status === s} disabled={!count(s)} onClick={() => setStatus(s)}>{cap(s)} {count(s)}</button>)}
        </div>
      )}
      {!shown.length && (apps.length ? <p className="note">No matches.</p> : <div className="empty-state"><Icon name="clipboard" size={22} /><p>Nothing yet. Applications appear here after a confirmation page, or when you click “Mark as applied”.</p></div>)}
      {shown.map((a) => (
        <details key={a.id} className="card" open={openId === a.id || undefined}>
          <summary>
            {a.date}: <strong>{a.role || 'Untitled role'}</strong>
            {a.company ? ` at ${a.company}` : ''} · {cap(a.status)}{a.confirmed ? <span className="ok"> <Icon name="checkCircle" size={14} /> confirmed</span> : ''}
          </summary>
          {/^https?:\/\//.test(a.url) ? <p><a href={a.url} target="_blank" rel="noreferrer noopener">{a.url}</a></p> : <label className="wide">Link <input placeholder="https://…" {...text(a, 'url')} /></label>}
          <p className="note">Job site: {a.ats || 'unknown'}. Resume: {a.resumeLabel || 'unknown'}.</p>
          <label>Company <input {...text(a, 'company')} /></label>
          <label>Role <input {...text(a, 'role')} /></label>
          <label>
            Status{' '}
            <select value={a.status} onChange={(e) => update(a.id, { status: e.target.value as Application['status'] })}>
              {STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
            </select>
          </label>
          <label className="wide">Notes <textarea {...text(a, 'notes')} /></label>
          {a.answers.length > 0 && (
            <details>
              <summary>Answers given ({a.answers.length})</summary>
              <dl>{a.answers.map((x, i) => <div key={i}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl>
            </details>
          )}
          <button type="button" onClick={() => confirm('Delete this application from the log?') && update(a.id, null)}>Delete</button>
        </details>
      ))}
    </fieldset>
    </>
  );
}
