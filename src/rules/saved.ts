import { z } from 'zod';
import { sensitivityOf } from './fields';
import { match, SENSITIVE_WORDS } from './match';
import { normalize } from './normalize';

// Saved question and answer pairs. Answers may use {{company}} and {{role}}.
export const SavedAnswer = z.strictObject({
  id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string(),
  learned: z.boolean().optional(), // from my own answer on a page; updated when I answer differently
});
export type SavedAnswer = z.infer<typeof SavedAnswer>;
export const SavedAnswers = z.array(SavedAnswer);

const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/g;

// null when a token has no value: an answer with a hole in it is worse than no answer.
export function renderAnswer(answer: string, vars: { company?: string; role?: string }): string | null {
  let missing = false;
  const out = answer.replace(TOKEN, (_, k: string) => {
    const v = (vars as Record<string, string | undefined>)[k];
    if (!v) missing = true;
    return v ?? '';
  });
  return missing ? null : out;
}

export async function loadSavedAnswers(): Promise<SavedAnswer[]> {
  const { savedAnswers } = await browser.storage.local.get('savedAnswers');
  return savedAnswers === undefined ? [] : SavedAnswers.parse(savedAnswers);
}

export async function saveSavedAnswers(list: SavedAnswer[]): Promise<void> {
  await browser.storage.local.set({ savedAnswers: SavedAnswers.parse(list) });
}

// Learning my answers, so a question I answered once is filled next time (hard rule 2: the value is mine).
// Only short answers to questions with no profile field, and never anything sensitive (rule 4) or per-job.
const PER_JOB = new Set(['textarea', 'richtext', 'file']);
// A one-time code question in any wording: its answers are never kept or reused (a code is good once).
export const isCodeQuestion = (label: string) =>
  match({ label })?.field === 'otp_code' || (/\b(code|pin|otp|passcode|token)\b/i.test(label) && /\b(verif\w*|security|one.?time|sent|enter|email|sms|text|digit|confirm\w*)\b/i.test(label));

export function learnable(row: { label: string; type: string; field?: string }, value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 120 || PER_JOB.has(row.type) || !row.label.trim() || isCodeQuestion(row.label)) return false;
  if (row.field && (sensitivityOf(row.field) !== 'none' || row.field === 'otp_code')) return false;
  if (SENSITIVE_WORDS.test(normalize(row.label))) return false;
  const m = match({ label: row.label });
  return !(m && (sensitivityOf(m.field) !== 'none' || m.field === 'otp_code')); // a one-time code is never kept
}

export function mergeLearned(list: SavedAnswer[], learned: { question: string; answer: string }[]): SavedAnswer[] {
  const out = [...list];
  for (const l of learned) {
    const i = out.findIndex((s) => normalize(s.question) === normalize(l.question));
    if (i < 0) out.push({ id: crypto.randomUUID(), question: l.question.trim(), answer: l.answer.trim(), learned: true });
    else if (out[i]!.learned) out[i] = { ...out[i]!, answer: l.answer.trim() }; // ones I wrote myself are mine to change
  }
  return out;
}

export async function rememberAnswers(learned: { question: string; answer: string }[]): Promise<void> {
  if (learned.length) await saveSavedAnswers(mergeLearned(await loadSavedAnswers(), learned));
}
