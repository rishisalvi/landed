import { useEffect, useState } from 'react';
import { BackgroundDoc, loadBackground, saveBackground } from '@/ai/background';
import { readText } from '@/profile/resume/read';
import { Icon } from './icons';

const KINDS: BackgroundDoc['kind'][] = ['paper', 'poster', 'abstract', 'other'];

// Papers, posters and abstracts Claude may draw on when drafting. Stored only here; for each question a
// few matching passages are picked on this computer and only those are sent.
export function BackgroundTab() {
  const [docs, setDocs] = useState<BackgroundDoc[] | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<BackgroundDoc['kind']>('abstract');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => void loadBackground().then(setDocs), []);
  if (!docs) return <p role="status">Loading…</p>;

  const store = async (next: BackgroundDoc[], note: string) => {
    await saveBackground(next);
    setDocs(next);
    setStatus(note);
  };
  const add = (d: Omit<BackgroundDoc, 'id' | 'added'>) =>
    store([...docs, BackgroundDoc.parse({ ...d, id: crypto.randomUUID(), added: new Date().toISOString().slice(0, 10) })], `Added “${d.title}”.`);

  const onFile = async (f: File) => {
    setStatus(`Reading ${f.name}…`);
    try {
      const body = (await readText(f)).slice(0, 200_000);
      if (!body.trim()) return setStatus(`No text found in ${f.name}. A scanned PDF has no text layer; paste the abstract instead.`);
      await add({ title: f.name.replace(/\.[^.]+$/, ''), kind: /poster/i.test(f.name) ? 'poster' : 'paper', text: body, fileName: f.name });
    } catch (e) {
      setStatus(`Could not read ${f.name}: ${(e as Error).message}`);
    }
  };

  return (
    <>
      <fieldset>
        <legend>Your papers, posters and abstracts</legend>
        <p className="note">
          When you click <b>Draft with Claude</b>, AutoApply picks the 3 passages here that best match the question, on this computer, and sends only those, as facts
          the draft must cite. The draft box shows which documents it will use before you click. Matching is by shared words, so a question has to use some of the
          same terms as the document.
        </p>
        {docs.length === 0 ? (
          <p className="empty-state">Nothing here yet. Add a PDF below or paste an abstract.</p>
        ) : (
          <ul className="doc-list">
            {docs.map((d) => (
              <li key={d.id} className="doc">
                <div className="doc-head">
                  <span className={`kind ${d.kind}`}>{d.kind}</span>
                  <strong>{d.title}</strong>
                  <span className="note">{Math.round(d.text.length / 1000) || '<1'}k characters · added {d.added}</span>
                  <span className="spacer" />
                  <button type="button" className="ghost" onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? 'Hide text' : 'Show text'}</button>
                  <button type="button" onClick={() => confirm(`Remove “${d.title}”?`) && void store(docs.filter((x) => x.id !== d.id), `Removed “${d.title}”.`)}>Remove</button>
                </div>
                {open === d.id && <pre className="doc-text">{d.text.slice(0, 5000)}{d.text.length > 5000 ? '\n…' : ''}</pre>}
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <label className="button primary">
            <Icon name="upload" /> Add PDF, DOCX or TXT
            <input type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Paste an abstract</legend>
        <div className="grid">
          <label className="field wide">
            <span className="label">Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Graph networks for protein contact prediction" />
          </label>
          <label className="field">
            <span className="label">Type</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as BackgroundDoc['kind'])}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="field wide">
            <span className="label">Text</span>
            <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the abstract, poster text or a summary of the work." />
          </label>
        </div>
        <div className="row">
          <button type="button" className="primary" disabled={!title.trim() || !text.trim()} onClick={() => void add({ title: title.trim(), kind, text: text.trim(), fileName: '' }).then(() => (setTitle(''), setText('')))}>
            Add to library
          </button>
        </div>
      </fieldset>
      <p aria-live="polite" className="note">{status}</p>
    </>
  );
}
