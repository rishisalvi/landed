import { useEffect, useState } from 'react';
import { emptyResume, ResumeData, ResumeEntry, type Profile } from '@/profile/schema';
import { resumePreview } from '@/ai/preview';
import { ask } from '@/engine/messages';
import type { ParseResult } from '@/profile/resume/parse';
import { readResume } from '@/profile/resume/read';
import { deleteResumeFile, loadResumeFile, REFERENCES_ID, saveResumeFile, TRANSCRIPT_ID } from '@/profile/store';
import { DiffReview } from './DiffReview';
import { Check, Lines, List, Review, Section, Text } from './ui';
import { Icon } from './icons';

type Props = { profile: Profile; onSave: (p: Profile) => Promise<void> };

type Mode =
  | { kind: 'list' }
  | { kind: 'correct'; entry: ResumeEntry; file: File | null; unparsed: ParseResult['unparsed']; isNew: boolean; text?: string }
  | { kind: 'diff'; entry: ResumeEntry; file: File | null; isNew: boolean };

export function ResumesTab({ profile, onSave }: Props) {
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [error, setError] = useState('');
  const existing = (id: string) => profile.resumes.find((r) => r.id === id);

  async function onFile(file: File, target?: ResumeEntry) {
    setError('');
    try {
      const { resume, unparsed, text } = await readResume(file);
      const base = target ?? { id: crypto.randomUUID(), label: file.name.replace(/\.[^.]+$/, ''), keywords: [], file_name: '', resume: emptyResume() };
      setMode({ kind: 'correct', entry: { ...base, file_name: file.name, resume }, file, unparsed, isNew: !target, text });
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  }

  async function commit(entry: ResumeEntry, file: File | null) {
    const parsed = ResumeEntry.parse(entry);
    if (file) await saveResumeFile(parsed.id, file);
    const resumes = existing(parsed.id) ? profile.resumes.map((r) => (r.id === parsed.id ? parsed : r)) : [...profile.resumes, parsed];
    await onSave({ ...profile, resumes });
    setMode({ kind: 'list' });
  }

  if (mode.kind === 'correct')
    return (
      <ResumeEditor
        entry={mode.entry}
        unparsed={mode.unparsed}
        text={mode.text}
        profile={profile}
        onCancel={() => setMode({ kind: 'list' })}
        // A freshly imported file is compared with what's saved; hand edits save directly.
        onDone={(entry) => (mode.file ? setMode({ kind: 'diff', entry, file: mode.file, isNew: mode.isNew }) : void commit(entry, null))}
        doneLabel={mode.file ? 'Review changes' : 'Save'}
      />
    );

  if (mode.kind === 'diff') {
    const before = existing(mode.entry.id) ?? { ...mode.entry, file_name: '', keywords: [], resume: emptyResume() };
    return (
      <DiffReview
        before={before}
        after={mode.entry}
        onCancel={() => setMode({ kind: 'list' })}
        onApply={(merged) => void commit(merged, mode.file)}
      />
    );
  }

  return (
    <>
      <Section title="Resumes" note="Each resume keeps its own work history, so what gets filled matches the file you upload. Parsing happens on this computer.">
        {profile.resumes.map((r) => (
          <div key={r.id} className="card wide">
            <strong>{r.label}</strong> {r.file_name ? <span>({r.file_name})</span> : <span>(no file stored)</span>}
            {r.keywords.length > 0 && <span> · keywords: {r.keywords.join(', ')}</span>}
            <span> · {r.resume.experience.length} jobs, {r.resume.education.length} schools</span>
            {[...r.resume.experience, ...r.resume.education, ...r.resume.projects].some((e) => e.needs_review) && <Review />}
            <div className="row">
              <button type="button" onClick={() => setMode({ kind: 'correct', entry: r, file: null, unparsed: [], isNew: false })}>Edit</button>
              <FilePick label="Replace file" onFile={(f) => void onFile(f, r)} />
              <button
                type="button"
                onClick={async () => {
                  if (!confirm(`Delete resume “${r.label}” and its stored file?`)) return;
                  await deleteResumeFile(r.id);
                  await onSave({ ...profile, resumes: profile.resumes.filter((x) => x.id !== r.id) });
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
        <div className="row wide">
          <FilePick label="Add resume (PDF or DOCX)" onFile={(f) => void onFile(f)} />
        </div>
        {error && <p role="alert" className="error">{error}</p>}
      </Section>
      <OneFile id={TRANSCRIPT_ID} title="Transcript" what="transcript" />
      <OneFile id={REFERENCES_ID} title="References" what="references file" />
    </>
  );
}

// Uploaded wherever a form asks for it (a transcript, a list of references). One file, used for every application.
function OneFile({ id, title, what }: { id: string; title: string; what: string }) {
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => void loadResumeFile(id).then((f) => setName(f?.name ?? null)), [id]);
  async function onFile(f: File) {
    setError('');
    try {
      await saveResumeFile(id, f);
      setName(f.name);
    } catch (e) {
      setError(`Could not save ${f.name}: ${(e as Error).message}`);
    }
  }
  return (
    <Section title={title} note={`Optional. Uploaded only where an application asks for a ${what}.`}>
      <div className="row wide">
        <span>{name ? <>Saved: <strong>{name}</strong></> : `No ${what} saved.`}</span>
        <FilePick label={name ? `Replace ${what}` : `Add ${what} (PDF)`} onFile={(f) => void onFile(f)} />
        {name && (
          <button type="button" onClick={() => void deleteResumeFile(id).then(() => setName(null))}>
            Remove
          </button>
        )}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </Section>
  );
}

function FilePick({ label, onFile }: { label: string; onFile: (f: File) => void }) {
  return (
    <label className="button">
      <Icon name="upload" /> {label}
      <input
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

// The correction screen: everything the parser found, editable, with uncertain entries marked.
function ResumeEditor(p: {
  entry: ResumeEntry;
  unparsed: ParseResult['unparsed'];
  text?: string;
  profile: Profile;
  onDone: (e: ResumeEntry) => void;
  onCancel: () => void;
  doneLabel: string;
}) {
  const [e, setE] = useState(p.entry);
  const [preview, setPreview] = useState<string | null>(null); // exactly what would be sent
  const [aiStatus, setAiStatus] = useState('');
  const sendToClaude = async () => {
    setAiStatus('Parsing with Claude…');
    const res = (await ask({ type: 'ai/parseResume', preview: preview! })) as { ok: boolean; error?: string; resume?: unknown; cost?: number };
    if (!res.ok) return setAiStatus(String(res.error));
    setE({ ...e, resume: ResumeData.parse(res.resume) });
    setPreview(null);
    setAiStatus(`Parsed by Claude (about $${Number(res.cost).toFixed(4)}). Check every entry; nothing is saved until you review the changes.`);
  };
  const r = e.resume;
  const setR = (resume: ResumeData) => setE({ ...e, resume });
  const patch = <K extends 'experience' | 'education' | 'projects'>(k: K, i: number, v: Partial<ResumeData[K][number]>) =>
    setR({ ...r, [k]: r[k].map((x, j) => (j === i ? { ...x, ...v } : x)) });
  const remove = (k: 'experience' | 'education' | 'projects', i: number) => setR({ ...r, [k]: r[k].filter((_, j) => j !== i) });
  const flagged = (x: { needs_review?: boolean | string }, k: 'experience' | 'education' | 'projects', i: number) =>
    x.needs_review && (
      <div className="wide">
        <Review note={x.needs_review} /> <button type="button" onClick={() => patch(k, i, { needs_review: undefined })}>Looks right</button>
      </div>
    );

  return (
    <div className="editor">
      <Section title="Resume">
        <Text label="Label" value={e.label} onChange={(label) => setE({ ...e, label })} />
        <List label="Matching keywords" value={e.keywords} onChange={(keywords) => setE({ ...e, keywords })} hint="e.g. Data, Backend" />
      </Section>

      <Section title="Experience" note="Newest first. Bullets are kept exactly as written.">
        {r.experience.map((x, i) => (
          <div key={`${i}/${r.experience.length}`} className={x.needs_review ? 'card wide flagged' : 'card wide'}>
            {flagged(x, 'experience', i)}
            <Text label="Company" value={x.company} onChange={(company) => patch('experience', i, { company })} />
            <Text label="Title" value={x.title} onChange={(title) => patch('experience', i, { title })} />
            <Text label="Location" value={x.location} onChange={(location) => patch('experience', i, { location })} />
            <Text label="Start" hint="YYYY-MM" value={x.start} onChange={(start) => patch('experience', i, { start })} />
            {!x.current && <Text label="End" hint="YYYY-MM" value={x.end ?? ''} onChange={(end) => patch('experience', i, { end })} />}
            <Check label="Current job" value={x.current} onChange={(current) => patch('experience', i, { current, end: current ? null : '' })} />
            <Lines label="Bullets" value={x.bullets} onChange={(bullets) => patch('experience', i, { bullets })} />
            <button type="button" onClick={() => remove('experience', i)}>Remove job</button>
          </div>
        ))}
        <button type="button" onClick={() => setR({ ...r, experience: [...r.experience, { company: '', title: '', location: '', start: '', end: '', current: false, bullets: [] }] })}>
          Add job
        </button>
      </Section>

      <Section title="Education">
        {r.education.map((x, i) => (
          <div key={`${i}/${r.education.length}`} className={x.needs_review ? 'card wide flagged' : 'card wide'}>
            {flagged(x, 'education', i)}
            <Text label="School" value={x.school} onChange={(school) => patch('education', i, { school })} />
            <Text label="Degree" value={x.degree} onChange={(degree) => patch('education', i, { degree })} />
            <List label="Majors" value={x.majors} onChange={(majors) => patch('education', i, { majors })} />
            <Text label="Start" hint="YYYY-MM" value={x.start} onChange={(start) => patch('education', i, { start })} />
            <Text label="End" hint="YYYY-MM" value={x.end} onChange={(end) => patch('education', i, { end })} />
            <Check label="Expected (not finished yet)" value={x.expected} onChange={(expected) => patch('education', i, { expected })} />
            <Text label="GPA" value={x.gpa} onChange={(gpa) => patch('education', i, { gpa })} />
            <Lines label="Activities" value={x.activities} onChange={(activities) => patch('education', i, { activities })} />
            <button type="button" onClick={() => remove('education', i)}>Remove school</button>
          </div>
        ))}
        <button type="button" onClick={() => setR({ ...r, education: [...r.education, { school: '', degree: '', majors: [], start: '', end: '', expected: false, gpa: '', activities: [] }] })}>
          Add school
        </button>
      </Section>

      <Section title="Projects">
        {r.projects.map((x, i) => (
          <div key={`${i}/${r.projects.length}`} className={x.needs_review ? 'card wide flagged' : 'card wide'}>
            {flagged(x, 'projects', i)}
            <Text label="Name" value={x.name} onChange={(name) => patch('projects', i, { name })} />
            <Text label="Context" value={x.context} onChange={(context) => patch('projects', i, { context })} />
            <Text label="Start" value={x.start} onChange={(start) => patch('projects', i, { start })} />
            <Text label="End" value={x.end} onChange={(end) => patch('projects', i, { end })} />
            <Lines label="Bullets" value={x.bullets} onChange={(bullets) => patch('projects', i, { bullets })} />
            <button type="button" onClick={() => remove('projects', i)}>Remove project</button>
          </div>
        ))}
        <button type="button" onClick={() => setR({ ...r, projects: [...r.projects, { name: '', context: '', start: '', end: '', bullets: [] }] })}>
          Add project
        </button>
      </Section>

      <Section title="Skills, awards, publications">
        <Lines
          label="Skills as “Category: a, b, c”"
          value={Object.entries(r.skills).map(([k, v]) => `${k}: ${v.join(', ')}`)}
          onChange={(lines) =>
            setR({
              ...r,
              skills: lines.reduce<Record<string, string[]>>((acc, l) => {
                const at = l.indexOf(':');
                const [k, items] = at >= 0 ? [l.slice(0, at).trim(), l.slice(at + 1)] : ['Skills', l];
                acc[k] = [...(acc[k] ?? []), ...items.split(',').map((s) => s.trim()).filter(Boolean)];
                return acc;
              }, {}),
            })
          }
        />
        <Lines label="Awards" value={r.awards} onChange={(awards) => setR({ ...r, awards })} />
        <Lines
          label="Publications as “citation | url”"
          value={r.publications.map((x) => (x.url ? `${x.citation} | ${x.url}` : x.citation))}
          onChange={(lines) =>
            setR({
              ...r,
              publications: lines.map((l) => {
                const at = l.lastIndexOf(' | ');
                return at >= 0 ? { citation: l.slice(0, at), url: l.slice(at + 3) } : { citation: l, url: '' };
              }),
            })
          }
        />
      </Section>

      {p.unparsed.length > 0 && (
        <Section title="Not imported" note="The parser didn't use these lines. Copy anything important into the fields above.">
          <ul className="wide unparsed">
            {p.unparsed.map((u, i) => (
              <li key={i}><small>{u.section}:</small> {u.text}</li>
            ))}
          </ul>
        </Section>
      )}

      {preview !== null && (
        <section className="wide preview" aria-label="What will be sent to Claude">
          <p>This is exactly what will be sent to Claude. Contact details have been removed.</p>
          <pre>{preview}</pre>
          <button type="button" className="primary" onClick={() => void sendToClaude()}>Send to Claude</button>{' '}
          <button type="button" onClick={() => setPreview(null)}>Cancel</button>
        </section>
      )}
      {aiStatus && <p aria-live="polite">{aiStatus}</p>}
      <div className="row sticky">
        <button type="button" disabled={!p.text} title={p.text ? undefined : 'Add the file again to parse it with Claude'} onClick={() => setPreview(resumePreview(p.text!, p.profile))}>
          Parse with Claude
        </button>
        <button type="button" className="primary" onClick={() => p.onDone(e)}>{p.doneLabel}</button>
        <button type="button" onClick={p.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
