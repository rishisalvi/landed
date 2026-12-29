import { z } from 'zod';

// Claude settings, key and spend, all in storage.local (trusted contexts only: worker and extension pages).
export const AiSettings = z.strictObject({
  draftModel: z.string().default('claude-sonnet-5-6'),
  classifyModel: z.string().default('claude-haiku-5-5'),
  monthlyCapUsd: z.number().positive().nullable().default(null),
  classifyLabels: z.boolean().default(false), // off by default: sends labels and options only, never values
});
export type AiSettings = z.infer<typeof AiSettings>;
const Usage = z.strictObject({ month: z.string(), usd: z.number(), calls: z.number() });
export type Usage = z.infer<typeof Usage>;

const month = () => new Date().toISOString().slice(0, 7);

export async function loadAi(): Promise<AiSettings> {
  return AiSettings.parse((await browser.storage.local.get('ai')).ai ?? {});
}
export const saveAi = (s: AiSettings) => browser.storage.local.set({ ai: AiSettings.parse(s) });

export async function loadKey(): Promise<string> {
  const { aiKey } = await browser.storage.local.get('aiKey');
  return typeof aiKey === 'string' ? aiKey : '';
}
export const saveKey = (key: string) => (key ? browser.storage.local.set({ aiKey: key.trim() }) : browser.storage.local.remove('aiKey'));
export const maskKey = (key: string) => (key ? `${key.slice(0, 7)}…${key.slice(-4)}` : '');

export async function loadUsage(): Promise<Usage> {
  const raw = Usage.safeParse((await browser.storage.local.get('aiUsage')).aiUsage);
  return raw.success && raw.data.month === month() ? raw.data : { month: month(), usd: 0, calls: 0 };
}
export async function recordSpend(usd: number) {
  const u = await loadUsage();
  await browser.storage.local.set({ aiUsage: { month: u.month, usd: u.usd + usd, calls: u.calls + 1 } });
}
