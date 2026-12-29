import { z } from 'zod';

// Saved question and answer pairs. Answers may use {{company}} and {{role}}.
export const SavedAnswer = z.strictObject({
  id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string(),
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
