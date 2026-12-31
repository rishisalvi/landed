import { useEffect, useState } from 'react';
import { loadApplications, saveApplications, STATUSES, toCsv, type Application } from '@/tracker/log';
import { BADGE_LIST, progress } from '@/tracker/xp';
import { Icon } from './icons';

// The application log: search, edit status and notes, see the answers given, export CSV.
export function TrackerTab() {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [q, setQ] = useState('');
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
  const shown = needle ? apps.filter((a) => [a.company, a.role, a.status, a.url, a.notes, a.ats, a.resumeLabel].join(' ').toLowerCase().includes(needle)) : apps;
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
          Search <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company, role, status, notes" />
        </label>
        <button type="button" onClick={exportCsv} disabled={!apps.length}>Export CSV</button>
      </div>
      {!shown.length && (apps.length ? <p className="note">No matches.</p> : <div className="empty-state"><Icon name="clipboard" size={22} /><p>Nothing yet. Applications appear here after a confirmation page, or when you click “Mark as applied”.</p></div>)}
      {shown.map((a) => (
        <details key={a.id} className="card">
          <summary>
            {a.date}: <strong>{a.role || 'Untitled role'}</strong>
            {a.company ? ` at ${a.company}` : ''} ({a.status}){a.confirmed ? <span className="ok"> <Icon name="checkCircle" size={14} /> confirmed</span> : ''}
          </summary>
          <p>
            {/^https?:\/\//.test(a.url) ? <a href={a.url} target="_blank" rel="noreferrer noopener">{a.url}</a> : a.url}
          </p>
          <p className="note">ATS: {a.ats || 'unknown'}. Resume: {a.resumeLabel || 'unknown'}.</p>
          <label>Company <input value={a.company} onChange={(e) => update(a.id, { company: e.target.value })} /></label>
          <label>Role <input value={a.role} onChange={(e) => update(a.id, { role: e.target.value })} /></label>
          <label>
            Status{' '}
            <select value={a.status} onChange={(e) => update(a.id, { status: e.target.value as Application['status'] })}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="wide">Notes <textarea value={a.notes} onChange={(e) => update(a.id, { notes: e.target.value })} /></label>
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
