import { useEffect, useState } from 'react';
import { loadSavedAnswers, saveSavedAnswers, type SavedAnswer } from '@/rules/saved';
import { Area, Text } from './ui';

// The saved answer bank. Exact matches follow the `saved_answers` rule; close matches are only ever suggestions.
export function SavedTab() {
  const [saved, setSaved] = useState<SavedAnswer[] | null>(null);
  const [list, setList] = useState<SavedAnswer[]>([]);
  const [status, setStatus] = useState('');

  useEffect(() => {
    loadSavedAnswers().then(
      (l) => (setSaved(l), setList(l)),
      () => setStatus('Saved answers could not be read. Nothing was changed.'),
    );
  }, []);

  if (!saved) return <p role="status">{status || 'Loading…'}</p>;
  const dirty = JSON.stringify(list) !== JSON.stringify(saved);
  const patch = (i: number, v: Partial<SavedAnswer>) => setList(list.map((s, j) => (j === i ? { ...s, ...v } : s)));

  return (
    <>
      <fieldset>
        <legend>Saved answers</legend>
        <p className="note">
          Use <code>{'{{company}}'}</code> and <code>{'{{role}}'}</code> for the job being applied to. An answer whose token has no value is not used.
        </p>
        {list.map((s, i) => (
          <div key={`${s.id}`} className="card">
            <Text wide label="Question" value={s.question} onChange={(question) => patch(i, { question })} />
            <Area label="Answer" value={s.answer} onChange={(answer) => patch(i, { answer })} />
            <button type="button" onClick={() => setList(list.filter((_, j) => j !== i))}>Delete</button>
          </div>
        ))}
        <button type="button" onClick={() => setList([...list, { id: crypto.randomUUID(), question: '', answer: '' }])}>Add saved answer</button>
      </fieldset>
      <div className="row sticky">
        <button
          type="button"
          className="primary"
          disabled={!dirty || list.some((s) => !s.question.trim())}
          onClick={async () => {
            await saveSavedAnswers(list);
            setSaved(list);
            setStatus('Saved');
          }}
        >
          Save answers
        </button>
        <span aria-live="polite">{dirty ? 'Unsaved changes' : status}</span>
      </div>
    </>
  );
}
