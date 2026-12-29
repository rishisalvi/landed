import { z } from 'zod';
import { tokens } from '@/rules/normalize';
import type { Fact } from './facts';

// Papers, posters and abstracts I keep for drafting. Stored only in this browser. For each question,
// a few relevant passages are picked here, on this computer, and only those are sent to Claude.
export const BackgroundDoc = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(300),
  kind: z.enum(['paper', 'poster', 'abstract', 'other']),
  text: z.string().max(200_000),
  fileName: z.string().max(300).default(''),
  added: z.string(),
});
export type BackgroundDoc = z.infer<typeof BackgroundDoc>;
export const Background = z.array(BackgroundDoc);

export async function loadBackground(): Promise<BackgroundDoc[]> {
  const r = Background.safeParse((await browser.storage.local.get('background')).background ?? []);
  return r.success ? r.data : [];
}
export const saveBackground = (docs: BackgroundDoc[]) => browser.storage.local.set({ background: Background.parse(docs) });

const PASSAGE = 900; // characters per passage
const MAX_PASSAGES = 3;
const PER_DOC = 2;

// Paragraphs, merged or split to about PASSAGE characters, cut at sentence ends where possible.
function passages(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const para of text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    for (const sentence of para.match(/[^.!?]+[.!?]*\s*/g) ?? [para]) {
      if (cur.length + sentence.length > PASSAGE && cur) {
        out.push(cur.trim());
        cur = '';
      }
      cur += sentence.length > PASSAGE ? sentence.slice(0, PASSAGE) : sentence;
    }
    if (cur.length > PASSAGE / 2) {
      out.push(cur.trim());
      cur = '';
    } else cur += ' ';
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const stem = (t: string) => t.replace(/(ing|ed|es|s)$/, '');

// BM25 over passages. The question's words count three times as much as the job description's.
export function relevantExcerpts(docs: BackgroundDoc[], q: { question: string; jd?: string; role?: string }): Fact[] {
  const all = docs.flatMap((d) => passages(d.text).map((text) => ({ d, text, words: tokens(`${d.title} ${text}`).map(stem) })));
  if (!all.length) return [];
  const df = new Map<string, number>();
  for (const p of all) for (const w of new Set(p.words)) df.set(w, (df.get(w) ?? 0) + 1);
  const avg = all.reduce((n, p) => n + p.words.length, 0) / all.length;
  const weights = new Map<string, number>();
  for (const w of tokens(q.question).map(stem)) weights.set(w, (weights.get(w) ?? 0) + 3);
  for (const w of tokens(`${q.role ?? ''} ${(q.jd ?? '').slice(0, 3000)}`).map(stem)) weights.set(w, (weights.get(w) ?? 0) + 0.5);
  const qWords = tokens(q.question).map(stem).filter((w) => df.has(w));

  const scored = all
    .map((p) => {
      const tf = new Map<string, number>();
      for (const w of p.words) tf.set(w, (tf.get(w) ?? 0) + 1);
      let score = 0;
      for (const [w, wt] of weights) {
        const f = tf.get(w);
        if (!f) continue;
        const idf = Math.log(1 + (all.length - df.get(w)! + 0.5) / (df.get(w)! + 0.5));
        score += wt * idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (p.words.length / avg))));
      }
      // Relevant to the question itself, not just the job: at least two of its words, or one rare one.
      const hits = qWords.filter((w) => tf.has(w));
      const onTopic = hits.length >= 2 || hits.some((w) => df.get(w)! <= Math.max(1, all.length / 10));
      return { ...p, score: onTopic ? score : 0 };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score);

  const picked: typeof scored = [];
  const perDoc = new Map<string, number>();
  for (const p of scored) {
    if (picked.length >= MAX_PASSAGES) break;
    if ((perDoc.get(p.d.id) ?? 0) >= PER_DOC || picked.some((x) => x.text === p.text)) continue;
    perDoc.set(p.d.id, (perDoc.get(p.d.id) ?? 0) + 1);
    picked.push(p);
  }
  return picked.map((p, i) => ({ id: `B${i + 1}`, text: `From my ${p.d.kind} “${p.d.title}”: ${p.text}` }));
}
