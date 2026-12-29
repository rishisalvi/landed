import { useMemo, useState } from 'react';
import { applyChanges, diff } from '@/profile/diff';

const show = (v: unknown): string =>
  v === undefined ? '—' : typeof v === 'string' ? v || '(empty)' : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join('\n') : JSON.stringify(v, null, 1);

// Import never silently overwrites (SPEC §1): every change is opt-in.
export function DiffReview<T>(p: { before: T; after: T; onApply: (merged: T) => void; onCancel: () => void }) {
  const changes = useMemo(() => diff(p.before, p.after), [p.before, p.after]);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setAccepted((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  if (changes.length === 0)
    return (
      <section className="diff">
        <p>No changes compared with what is saved.</p>
        <button type="button" onClick={p.onCancel}>Back</button>
      </section>
    );

  return (
    <section className="diff" aria-label="Review changes">
      <h2>Review {changes.length} change{changes.length === 1 ? '' : 's'}</h2>
      <div className="row">
        <button type="button" onClick={() => setAccepted(new Set(changes.map((c) => c.id)))}>Select all</button>
        <button type="button" onClick={() => setAccepted(new Set())}>Select none</button>
      </div>
      <ul>
        {changes.map((c) => (
          <li key={c.id} className={`change ${c.op}`}>
            <label>
              <input type="checkbox" checked={accepted.has(c.id)} onChange={() => toggle(c.id)} />
              <strong>{c.op === 'add' ? 'Add' : c.op === 'remove' ? 'Remove' : 'Change'}</strong> <code>{c.id}</code>
            </label>
            <div className="sides">
              <pre aria-label="Current">{show(c.before)}</pre>
              <pre aria-label="New">{show(c.after)}</pre>
            </div>
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="primary" disabled={accepted.size === 0} onClick={() => p.onApply(applyChanges(p.before, p.after, accepted))}>
          Apply {accepted.size} selected
        </button>
        <button type="button" onClick={p.onCancel}>Cancel</button>
      </div>
    </section>
  );
}
