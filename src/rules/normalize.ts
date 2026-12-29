// Lowercase, strip punctuation and required markers, collapse spaces. Negations ("not", "without") survive.
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // résumé → resume
    .replace(/[’‘`]/g, "'")
    .replace(/\((required|optional)\)/g, ' ')
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const STOP = new Set(['a', 'an', 'the', 'your', 'you', 'do', 'are', 'is', 'of', 'to', 'in', 'for', 'please', 'what', 'have', 'if', 'any', 'and', 'or', 'with', 'this', 'at']);

export const tokens = (s: string) => normalize(s).split(' ').filter((t) => t && !STOP.has(t));

// Dice coefficient over content words. Used only for suggestions and custom-field fallbacks.
export function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let both = 0;
  for (const t of ta) if (tb.has(t)) both++;
  return (2 * both) / (ta.size + tb.size);
}
