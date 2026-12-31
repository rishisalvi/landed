import { useEffect, useRef, useState } from 'react';
import { aiMayAnswer, WHY_US } from '@/ai/policy';
import { ask } from '@/engine/messages';
import type { Row } from '@/engine/state';
import { loadSavedAnswers, saveSavedAnswers } from '@/rules/saved';

// "Draft with Claude" for one open question. Nothing is sent until I click, and nothing reaches the page
// until I click Insert (hard rules 2 and 3).

const TEXTUAL = new Set(['text', 'textarea', 'richtext']);
// An optional box skipped on purpose can still be answered if I choose to.
export const optionalSkip = (r: Row) => r.status === 'skipped' && r.reason === 'Optional: skipped';
export const draftable = (r: Row) =>
  TEXTUAL.has(r.type) && (r.status === 'needs_user' || r.status === 'ask' || r.status === 'failed' || (r.status === 'skipped' && !!r.flag) || optionalSkip(r)) && aiMayAnswer(r.label, r.field);

interface Estimate { usd: number; month: number; cap: number | null; hasKey: boolean; aiBanned: boolean; allowed: boolean; sources?: string[] }
interface Draft { answer: string; missingInfo: string[]; warnings: string[]; cost: number; month: number }

export const DRAFT_ALL = 'autoapply:draft-all';

export function DraftBox({ row, tabId, copyOnly = false }: { row: Pick<Row, 'key' | 'label'>; tabId: number; copyOnly?: boolean }) {
  const [est, setEst] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [reason, setReason] = useState('');
  const [needReason, setNeedReason] = useState(WHY_US.test(row.label));
  const [answers, setAnswers] = useState<string[]>([]);
  const [showAnyway, setShowAnyway] = useState(false);
  const [note, setNote] = useState('');

  // Local only: prices the prompt without calling the API.
  useEffect(() => void ask({ type: 'ai/estimate', tabId, key: row.key }).then((r) => r.ok && setEst(r as unknown as Estimate)), [tabId, row.key]);

  const send = async (mode: 'new' | 'shorter' | 'specific') => {
    setBusy(true);
    setError('');
    const r = await ask({
      type: 'ai/draft', tabId, key: row.key, mode, instruction: instruction || undefined, reason: reason || undefined,
      answers: draft?.missingInfo.map((q, i) => (answers[i] ? `${q} ${answers[i]}` : '')).filter(Boolean),
      previous: mode === 'new' ? undefined : text,
    });
    setBusy(false);
    if (!r.ok) {
      if ((r as { code?: string }).code === 'need_reason') setNeedReason(true);
      setError(String(r.error));
      return;
    }
    const d = r as unknown as Draft;
    setDraft(d);
    setText(d.answer);
    setShowAnyway(false);
    setEst((e) => e && { ...e, month: d.month });
  };

  // "Draft all" (one click of mine) asks each box to draft once.
  const latest = useRef({ send, needReason, draft });
  useEffect(() => void (latest.current = { send, needReason, draft }));
  useEffect(() => {
    if (copyOnly || optionalSkip(row as Row)) return; // writing tools never join "Draft all"; "Draft all" is for Needs you only: optional boxes cost nothing unless I ask
    const onAll = () => {
      const l = latest.current;
      if (!l.needReason && !l.draft) void l.send('new');
    };
    addEventListener(DRAFT_ALL, onAll);
    return () => removeEventListener(DRAFT_ALL, onAll);
  }, [row, copyOnly]);

  if (est && !est.allowed) return null;
  if (est?.aiBanned) return <p className="muted">This page says AI-written answers are not allowed, so drafting is off here.</p>;

  const capHit = !!est && est.cap !== null && est.month + est.usd > est.cap;
  const missing = draft && draft.missingInfo.length > 0 && !showAnyway;

  return (
    <div className="draft">
      {needReason && !draft && (
        <label>
          Why do you want this job? One real reason, in your own words <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {!draft && (
        <div className="inline">
          <input aria-label={`Instruction for Claude about ${row.label}`} placeholder="Optional one-line instruction" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          <button type="button" disabled={busy || !est?.hasKey || capHit || (needReason && !reason.trim())} onClick={() => void send('new')}>
            Draft with Claude{est ? ` (about $${est.usd.toFixed(3)})` : ''}
          </button>
        </div>
      )}
      {!!est?.sources?.length && <p className="muted">Also draws on: {est.sources.join(' · ')}</p>}
      {est && !est.hasKey && (
        <p className="muted">
          Drafting needs a Claude API key.{' '}
          <button type="button" className="link" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/options.html#claude') })}>Set it up</button>
        </p>
      )}
      {capHit && <p className="muted">This draft would go over your monthly cap.</p>}
      {busy && (
        <p className="muted">
          Drafting… <button type="button" className="link" onClick={() => void ask({ type: 'ai/cancel', tabId, key: row.key })}>Cancel</button>
        </p>
      )}
      {error && <p role="alert" className="err">{error}</p>}
      {missing && (
        <div className="missing">
          <p>Claude needs this from you first:</p>
          {draft.missingInfo.map((q, i) => (
            <label key={q}>
              {q} <input value={answers[i] ?? ''} onChange={(e) => setAnswers(Object.assign([...answers], { [i]: e.target.value }))} />
            </label>
          ))}
          <button type="button" disabled={busy} onClick={() => void send('new')}>Draft again with my answers</button>{' '}
          <button type="button" className="link" onClick={() => setShowAnyway(true)}>Show the draft anyway</button>
        </div>
      )}
      {draft && !missing && (
        <>
          {draft.warnings.map((w) => <p key={w} className="warn" role="alert">! {w}</p>)}
          <textarea aria-label={`Claude draft for ${row.label}`} value={text} onChange={(e) => setText(e.target.value)} rows={6} />
          <p className="muted">
            {text.length} characters, {text.trim().split(/\s+/).filter(Boolean).length} words. This draft cost about ${draft.cost.toFixed(4)}; this month ${draft.month.toFixed(4)}.
          </p>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => void send('shorter')}>Shorter</button>
            <button type="button" disabled={busy} onClick={() => void send('specific')}>More specific</button>
            <button type="button" disabled={busy} onClick={() => void send('new')}>Regenerate</button>
            {copyOnly ? (
              <button type="button" disabled={!text.trim()} onClick={() => void navigator.clipboard.writeText(text).then(() => setNote('Copied. Read it over before you send it.'))}>Copy</button>
            ) : (<>
            <button type="button" disabled={busy || !text.trim()} onClick={() => void ask({ type: 'run/fillOne', tabId, key: row.key, value: text, ai: true }).then(() => setNote('Inserted. Check it on the page.'))}>
              Insert
            </button>
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() =>
                void loadSavedAnswers()
                  .then((l) => saveSavedAnswers([...l, { id: crypto.randomUUID(), question: row.label, answer: text }]))
                  .then(() => setNote('Saved to your answers.'))
              }
            >
              Save to answers
            </button>
            </>)}
          </div>
          <input aria-label="Instruction for the next version" placeholder="Optional instruction for the next version" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          {note && <p className="muted" aria-live="polite">{note}</p>}
        </>
      )}
    </div>
  );
}
