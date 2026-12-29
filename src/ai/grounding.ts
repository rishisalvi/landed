import type { Limit } from './prompt';

// Checks in code, not trust: every number and proper noun in a draft must appear in my facts, my notes
// or the question. The job description is not grounding, since it is untrusted page text.

const COMMON = new Set(['I', 'I\'m', 'I\'ve', 'I\'d', 'I\'ll', 'My', 'The', 'A', 'An', 'In', 'At', 'On', 'As', 'And', 'But', 'This', 'That', 'When', 'While', 'With', 'For', 'To', 'Our', 'We', 'It', 'If', 'So', 'Since', 'After', 'Before', 'During']);

export function claims(answer: string): string[] {
  const nums = answer.match(/[$€£]?\d[\d,.]*(?:%|\+|[kKmMbB]\b)?/g) ?? [];
  const nouns: string[] = [];
  // Capitalized words not at the start of a sentence, plus acronyms anywhere.
  const re = /(^|[.!?]\s+|\s)([A-Z][\w+#.-]*[\w+#]|[A-Z]{2,})/g;
  for (let m = re.exec(answer); m; m = re.exec(answer)) {
    const sentenceStart = m.index === 0 || /[.!?]\s+$/.test(m[1]!);
    const w = m[2]!.replace(/[.,]$/, '');
    if (COMMON.has(w)) continue;
    if (sentenceStart && !/^[A-Z]{2,}$/.test(w)) continue;
    nouns.push(w);
  }
  return [...new Set([...nums.map((n) => n.replace(/[.,]$/, '')), ...nouns])];
}

const NUM = /[$€£]?\d[\d,.]*(?:%|\+|[kKmMbB]\b)?/g;
const bare = (n: string) => n.replace(/[$€£,%+]/g, '').replace(/\.$/, '').toLowerCase();

export function ground(answer: string, facts: string[], trusted: string[]): string[] {
  const hay = [...facts, ...trusted].join(' \n ');
  // Whole tokens only: "20" is not grounded by "2023".
  const nums = new Set((hay.match(NUM) ?? []).map(bare));
  const lower = hay.toLowerCase();
  return claims(answer).filter((c) =>
    /\d/.test(c) ? !nums.has(bare(c)) : !new RegExp(`(^|[^\\w])${c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`).test(lower),
  );
}

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export function overLimit(answer: string, l?: Limit): string | null {
  if (l?.chars && answer.length > l.chars) return `over the ${l.chars} character limit (${answer.length})`;
  if (l?.words && words(answer) > l.words) return `over the ${l.words} word limit (${words(answer)})`;
  return null;
}
