import { useEffect, useId, useState, type ReactNode } from 'react';
import { Icon } from './icons';

// Small controlled inputs shared by the options tabs. Values stay in the form the schema uses.

type Rec = Record<string, unknown>;

export const getAt = (o: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((a, k) => (a as Rec | undefined)?.[k], o);

export function setAt<T>(o: T, path: string, v: unknown): T {
  const next = structuredClone(o);
  const keys = path.split('.');
  let cur = next as Rec;
  for (const k of keys.slice(0, -1)) cur = cur[k] as Rec;
  cur[keys.at(-1)!] = v;
  return next;
}

export function Text(p: { label: string; value: string; onChange: (v: string) => void; hint?: string; wide?: boolean }) {
  const id = useId();
  return (
    <div className={p.wide ? 'field wide' : 'field'}>
      <label htmlFor={id}>{p.label}</label>
      <input id={id} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
      {p.hint && <small>{p.hint}</small>}
    </div>
  );
}

export function Num(p: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      <input
        id={id}
        type="number"
        value={p.value ?? ''}
        onChange={(e) => p.onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </div>
  );
}

export function YesNo(p: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      <select
        id={id}
        value={p.value === null ? '' : p.value ? 'yes' : 'no'}
        onChange={(e) => p.onChange(e.target.value === '' ? null : e.target.value === 'yes')}
      >
        <option value="">Not set (ask me)</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </div>
  );
}

export function Check(p: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} /> {p.label}
    </label>
  );
}

// One item per line. The raw text stays local so parsing never fights the cursor; blank lines are dropped.
export function Lines(p: { label: string; value: string[]; onChange: (v: string[]) => void; rows?: number }) {
  const id = useId();
  const [raw, setRaw] = useState(() => p.value.join('\n'));
  return (
    <div className="field wide">
      <label htmlFor={id}>{p.label} <small>(one per line)</small></label>
      <textarea
        id={id}
        rows={p.rows ?? Math.max(2, p.value.length + 1)}
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          p.onChange(e.target.value.split('\n').filter((l) => l.trim() !== ''));
        }}
      />
    </div>
  );
}

export function Area(p: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field wide">
      <label htmlFor={id}>{p.label}</label>
      <textarea id={id} rows={4} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
    </div>
  );
}

export function List(p: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string }) {
  const [raw, setRaw] = useState(() => p.value.join(', '));
  return (
    <Text
      label={p.label}
      hint={p.hint ?? 'Comma separated'}
      value={raw}
      onChange={(v) => {
        setRaw(v);
        p.onChange(v.split(',').map((s) => s.trim()).filter(Boolean));
      }}
    />
  );
}

export const Section = (p: { title: string; children: ReactNode; note?: string }) => (
  <fieldset>
    <legend>{p.title}</legend>
    {p.note && <p className="note">{p.note}</p>}
    <div className="grid">{p.children}</div>
  </fieldset>
);

export const Review = ({ note }: { note?: string | boolean }) => (
  <span className="review" role="status">
    <Icon name="alert" size={14} /> {typeof note === 'string' && note ? note : 'Check this entry'}
  </span>
);

// The on/off key as Chrome has it now ("Ctrl+Q", "⌃Q"), '' if none is set. Chrome owns shortcuts: they are
// changed on its own page, which only an extension page may open.
export function useShortcut(): string | undefined {
  const [key, setKey] = useState<string>();
  useEffect(() => {
    const read = () => void browser.commands.getAll().then((all) => setKey(all.find((c) => c.name === 'toggle-autoapply')?.shortcut ?? ''));
    read();
    window.addEventListener('focus', read); // back from Chrome's page with a new key
    return () => window.removeEventListener('focus', read);
  }, []);
  return key;
}
export const openShortcuts = () => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
export function ShortcutKeys({ value }: { value: string }) {
  return value ? <>{value.split('+').map((k, i) => <span key={i}>{i > 0 && '+'}<kbd>{k}</kbd></span>)}</> : <em>not set</em>;
}
