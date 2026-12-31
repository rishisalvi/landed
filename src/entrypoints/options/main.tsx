import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Profile } from '@/profile/schema';
import { loadProfile, saveProfile } from '@/profile/store';
import { profileFromYaml, profileToYaml } from '@/profile/yaml';
import { DiffReview } from './DiffReview';
import { ProfileTab } from './ProfileTab';
import { ResumesTab } from './ResumesTab';
import { RulesTab } from './RulesTab';
import { SavedTab } from './SavedTab';
import { ClaudeTab } from './ClaudeTab';
import { TrackerTab } from './TrackerTab';
import { BackgroundTab } from './BackgroundTab';
import { makeBackup, restoreBackup, wipeEverything } from '@/profile/backup';
import { AUTO_BACKUP_FILE, startAutoBackup, writeBackup } from '@/profile/autobackup';
import { Icon, Logo, type IconName } from './icons';
import './style.css';
import './y2k.css';

const TABS = ['Profile', 'Resumes', 'Background', 'Rules', 'Saved answers', 'Tracker', 'Claude', 'Import / export'] as const;
type Tab = (typeof TABS)[number];
const ABOUT: Record<Tab, { icon: IconName; text: string }> = {
  Profile: { icon: 'user', text: 'Contact details, links, eligibility and the answers Landed fills.' },
  Resumes: { icon: 'file', text: 'Resume files and their work history, plus your transcript.' },
  Background: { icon: 'book', text: 'Papers, posters and abstracts Claude can draw on when drafting.' },
  Rules: { icon: 'sliders', text: 'Per-field rules: always, never, ask me, or only when required.' },
  'Saved answers': { icon: 'message', text: 'Answers you wrote once and reuse, with {{company}} and {{role}}.' },
  Tracker: { icon: 'clipboard', text: 'Applications you marked as applied. Search and export to CSV.' },
  Claude: { icon: 'sparkle', text: 'API key, models and a monthly spending cap.' },
  'Import / export': { icon: 'transfer', text: 'profile.yaml import and export, full backup, delete everything.' },
};

function App() {
  // options.html#claude (or #resumes …) opens that tab: the side panel links straight to it.
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.toLowerCase().replace(/\W+/g, '') === location.hash.slice(1)) ?? 'Profile');
  const [saved, setSaved] = useState<Profile | null>(null);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [version, setVersion] = useState(0); // remounts editors so local text state can't go stale
  const [status, setStatus] = useState('');
  const [loadError, setLoadError] = useState('');
  const [conflict, setConflict] = useState(false); // changed elsewhere while I had unsaved edits

  useEffect(() => {
    loadProfile().then(
      (p) => (setSaved(p), setDraft(p)),
      () => setLoadError('Your saved profile could not be read. Nothing was changed. Import a YAML backup to replace it.'),
    );
  }, []);

  // The worker's quick menu can save the profile while this page is open: adopt that copy instead of
  // overwriting it later. With unsaved edits here, warn instead.
  const current = useRef({ saved, draft });
  useEffect(() => void (current.current = { saved, draft }), [saved, draft]);
  useEffect(() => {
    const onChange = (changes: Record<string, { newValue?: unknown }>) => {
      if (!changes.profile?.newValue) return;
      const r = Profile.safeParse(changes.profile.newValue);
      if (!r.success) return;
      const { saved: old, draft: d } = current.current;
      if (JSON.stringify(old) === JSON.stringify(r.data)) return;
      setSaved(r.data);
      if (JSON.stringify(d) === JSON.stringify(old)) {
        setDraft(r.data);
        setVersion((v) => v + 1);
      } else setConflict(true);
    };
    browser.storage.local.onChanged.addListener(onChange);
    return () => browser.storage.local.onChanged.removeListener(onChange);
  }, []);

  async function save(p: Profile) {
    const r = Profile.safeParse(p);
    if (!r.success) {
      setStatus(`Not saved: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    await saveProfile(r.data);
    setSaved(r.data);
    setDraft(r.data);
    setVersion((v) => v + 1);
    setConflict(false);
    setStatus('Saved');
  }

  if (loadError) return <main><p role="alert" className="error">{loadError}</p><ImportExport current={null} onSave={save} /></main>;
  if (!draft || !saved) return <main><p>Loading…</p></main>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Logo /> Landed</div>
        <nav role="tablist" aria-orientation="vertical">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => (setTab(t), history.replaceState(null, '', `#${t.toLowerCase().replace(/\W+/g, '')}`))}>
              <Icon name={ABOUT[t].icon} size={18} className="ico" /> {t}
            </button>
          ))}
        </nav>
        <p className="side-note"><Icon name="shield" size={15} /> Everything stays in this browser. Nothing is ever submitted for you.</p>
      </aside>
    <main className="content">
      <FreshInstall />
      <header className="page-head">
        <h1>{tab}</h1>
        <p className="note">{ABOUT[tab].text}</p>
      </header>
      {tab === 'Profile' && (
        <>
          <ProfileTab key={version} profile={draft} onChange={(p) => (setDraft(p), setStatus(''))} />
          <div className="row sticky">
            <button type="button" className="primary" disabled={!dirty} onClick={() => void save(draft)}>Save profile</button>
            <button type="button" disabled={!dirty} onClick={() => (setDraft(saved), setVersion((v) => v + 1))}>Discard changes</button>
            <span aria-live="polite">
              {conflict ? 'The profile was changed in another window. Saving keeps your edits and replaces those changes. ' : ''}
              {dirty ? 'Unsaved changes' : status}
            </span>
          </div>
        </>
      )}
      {tab === 'Resumes' && <ResumesTab key={version} profile={saved} onSave={save} />}
      {tab === 'Rules' && <RulesTab key={version} profile={saved} onSave={save} />}
      {tab === 'Saved answers' && <SavedTab />}
      {tab === 'Tracker' && <TrackerTab />}
      {tab === 'Claude' && <ClaudeTab />}
      {tab === 'Import / export' && <ImportExport key={version} current={saved} onSave={save} />}
      {tab === 'Background' && <BackgroundTab />}
    </main>
    </div>
  );
}

function ImportExport({ current, onSave }: { current: Profile | null; onSave: (p: Profile) => Promise<void> }) {
  const [incoming, setIncoming] = useState<Profile | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  if (incoming)
    return current ? (
      <DiffReview before={current} after={incoming} onCancel={() => setIncoming(null)} onApply={(p) => void onSave(p)} />
    ) : (
      <div className="row">
        <span>Replace the unreadable profile with this file?</span>
        <button type="button" className="primary" onClick={() => void onSave(incoming)}>Replace</button>
      </div>
    );

  return (
    <fieldset>
      <legend>Profile file</legend>
      <p className="note">profile.yaml holds your profile and rules, not resume files, saved answers, the tracker or the API key. Import shows each change for you to accept.</p>
      <div className="row">
        <label className="button">
          <Icon name="upload" /> Import profile.yaml
          <input
            type="file"
            accept=".yaml,.yml"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const r = profileFromYaml(await f.text());
              if (r.ok) {
                setErrors([]);
                setIncoming(r.profile);
              }
              else setErrors(r.errors);
            }}
          />
        </label>
        {current && (
          <button
            type="button"
            onClick={() => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([profileToYaml(current)], { type: 'text/yaml' }));
              a.download = 'autoapply-profile.yaml';
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Export YAML
          </button>
        )}
      </div>
      {errors.length > 0 && (
        <div role="alert" className="error">
          <p>Nothing was imported. Fix these in the file and try again:</p>
          <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <BackupAndWipe />
    </fieldset>
  );
}

startAutoBackup();
createRoot(document.getElementById('root')!).render(<App />);

// Pick a backup file and replace everything with it. All or nothing.
function RestoreInput() {
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <>
      <label className="button">
        <Icon name="upload" /> Restore from backup
        <input
          type="file"
          accept=".json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !confirm('Restoring replaces everything stored now (an API key saved here is kept). Continue?')) return;
            const r = await restoreBackup(await f.text());
            if (r.ok) location.reload();
            else setErrors(r.errors);
          }}
        />
      </label>
      {errors.length > 0 && (
        <div role="alert" className="error">
          <p>Nothing was restored. This file is not a valid backup:</p>
          <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
    </>
  );
}

// A new install starts empty: offer the automatic backup first.
function FreshInstall() {
  const [fresh, setFresh] = useState(false);
  useEffect(() => void browser.storage.local.get('profile').then((r) => setFresh(r.profile === undefined)), []);
  if (!fresh) return null;
  return (
    <section className="card restore-banner" aria-label="Restore your data">
      <p><b>Reinstalled Landed?</b> Bring back your profile, resumes, answers, tracker and API key from the automatic backup: pick <code>{AUTO_BACKUP_FILE}</code> in your Downloads folder.</p>
      <RestoreInput />
    </section>
  );
}

// Full backup (everything but the API key), restore, and full wipe (SPEC §9).
function BackupAndWipe() {
  const [status, setStatus] = useState('');
  const [confirmWipe, setConfirmWipe] = useState('');
  const download = async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(await makeBackup(), null, 1)], { type: 'application/json' }));
    a.download = `autoapply-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <h3>Full backup</h3>
      <p className="note">
        One file with your profile, resumes and their files, saved answers, tracker and Claude settings. It does not include the API key. Keep it somewhere private:
        it holds all your personal data.
      </p>
      <div className="row">
        <button type="button" onClick={() => void download()}>Download full backup</button>
        <RestoreInput />
      </div>
      <p className="note">An automatic copy, with the API key, is kept in your Downloads folder as <code>{AUTO_BACKUP_FILE}</code> and rewritten a few seconds after each change. After you remove and reinstall Landed, restore from it. It holds your API key too: don’t share it or put it in a repository.</p>
      <div className="danger-zone">
        <h3><Icon name="alert" /> Delete everything</h3>
        <p className="note">Removes your profile, resumes, saved answers, tracker, Claude key and settings, run state, and access to sites you allowed. This cannot be undone.</p>
        <div className="row">
          <label className="field">
            <span className="label">Type DELETE to confirm</span>
            <input value={confirmWipe} onChange={(e) => setConfirmWipe(e.target.value)} />
          </label>
          <button type="button" className="danger" disabled={confirmWipe !== 'DELETE'} onClick={() => void wipeEverything().then(() => writeBackup(true).catch(() => false)).then(() => (setStatus('Everything was deleted, and the automatic backup emptied. Reloading…'), location.reload()))}>
            Delete all Landed data
          </button>
        </div>
      </div>
      <p aria-live="polite">{status}</p>
    </>
  );
}
