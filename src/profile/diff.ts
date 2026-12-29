export interface Change {
  id: string; // stable path, e.g. resumes[default].experience[Acme|2022-01].bullets
  op: 'add' | 'remove' | 'change';
  before: unknown;
  after: unknown;
}

// Arrays of entries are matched by identity, not position, so a reordered list is not a pile of changes.
const KEYS: Record<string, (x: Record<string, unknown>) => string> = {
  resumes: (x) => String(x.id),
  experience: (x) => `${x.company}|${x.start}`,
  education: (x) => `${x.school}|${x.start}`,
  projects: (x) => String(x.name),
  publications: (x) => String(x.citation),
  eligibility: (x) => String(x.country),
  custom_fields: (x) => String(x.key),
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// One walk serves both diff and apply: `decide` sees each change and says whether to take `after`.
function walk(a: unknown, b: unknown, path: string, key: string, decide: (c: Change) => boolean): unknown {
  const leaf = (): unknown => (same(a, b) ? a : decide({ id: path, op: 'change', before: a, after: b }) ? b : a);

  if (isObj(a) && isObj(b)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in b)) {
        if (!decide({ id: p, op: 'remove', before: a[k], after: undefined })) out[k] = a[k];
      } else if (!(k in a)) {
        if (decide({ id: p, op: 'add', before: undefined, after: b[k] })) out[k] = b[k];
      } else out[k] = walk(a[k], b[k], p, k, decide);
    }
    return out;
  }

  const keyOf = KEYS[key];
  if (keyOf && Array.isArray(a) && Array.isArray(b) && [...a, ...b].every(isObj)) {
    const oldByKey = new Map(a.map((x) => [keyOf(x), x]));
    const newKeys = new Set(b.map((x) => keyOf(x)));
    const out: unknown[] = [];
    for (const x of b) {
      const k = keyOf(x);
      const p = `${path}[${k}]`;
      if (oldByKey.has(k)) out.push(walk(oldByKey.get(k), x, p, '', decide));
      else if (decide({ id: p, op: 'add', before: undefined, after: x })) out.push(x);
    }
    a.forEach((x, i) => {
      const k = keyOf(x);
      if (!newKeys.has(k) && !decide({ id: `${path}[${k}]`, op: 'remove', before: x, after: undefined }))
        out.splice(Math.min(i, out.length), 0, x);
    });
    return out;
  }
  return leaf();
}

export function diff(before: unknown, after: unknown): Change[] {
  const changes: Change[] = [];
  walk(before, after, '', '', (c) => (changes.push(c), false));
  return changes;
}

export const applyChanges = <T>(before: T, after: T, accepted: ReadonlySet<string>): T =>
  walk(before, after, '', '', (c) => accepted.has(c.id)) as T;
