import { z } from 'zod';
import { AiSettings } from '@/ai/settings';
import { Profile } from '@/profile/schema';
import { StoredFile } from '@/profile/store';
import { SavedAnswers } from '@/rules/saved';
import { Application } from '@/tracker/log';

// One JSON file with everything except the API key, which I re-enter after a restore.
export const Backup = z.strictObject({
  format: z.literal('autoapply-backup'),
  version: z.literal(1),
  created: z.string(),
  profile: Profile.optional(),
  savedAnswers: SavedAnswers.optional(),
  applications: z.array(Application).optional(),
  ai: AiSettings.optional(),
  resumeFiles: z.record(z.string(), StoredFile).default({}),
  background: z.unknown().optional(), // papers and abstracts (src/ai/background.ts), re-checked on load
});
export type Backup = z.infer<typeof Backup>;

export async function makeBackup(): Promise<Backup> {
  const all = await browser.storage.local.get(null);
  const resumeFiles = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('resumeFile:')).map(([k, v]) => [k.slice('resumeFile:'.length), v]));
  return Backup.parse({
    format: 'autoapply-backup', version: 1, created: new Date().toISOString(),
    profile: all.profile, savedAnswers: all.savedAnswers, applications: all.applications, ai: all.ai, resumeFiles, background: all.background,
  });
}

// All or nothing: a file that fails validation changes nothing. Replaces what is stored; the key is kept.
export async function restoreBackup(text: string): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Not a JSON file'] };
  }
  const r = Backup.safeParse(json);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'file'}: ${i.message}`) };
  const b = r.data;
  const { aiKey } = await browser.storage.local.get('aiKey');
  await browser.storage.local.clear();
  await browser.storage.local.set({
    ...(b.profile ? { profile: b.profile } : {}),
    ...(b.savedAnswers ? { savedAnswers: b.savedAnswers } : {}),
    ...(b.applications ? { applications: b.applications } : {}),
    ...(b.ai ? { ai: b.ai } : {}),
    ...(b.background ? { background: b.background } : {}),
    ...(aiKey ? { aiKey } : {}),
    ...Object.fromEntries(Object.entries(b.resumeFiles).map(([id, f]) => [`resumeFile:${id}`, f])),
  });
  return { ok: true };
}

// Full wipe: every stored value, run state, the API key, sites I allowed and optional permissions.
export async function wipeEverything() {
  await browser.storage.local.clear();
  await browser.storage.session.clear();
  const sites = (await browser.scripting.getRegisteredContentScripts()).filter((s) => s.id.startsWith('site:'));
  if (sites.length) await browser.scripting.unregisterContentScripts({ ids: sites.map((s) => s.id) });
  // Only what I granted on click; the built-in ATS hosts are part of the install and cannot be removed.
  const origins = sites.flatMap((s) => s.matches ?? []);
  const tabs = (await browser.permissions.contains({ permissions: ['tabs'] })) ? (['tabs'] as const) : [];
  if (origins.length || tabs.length) await browser.permissions.remove({ origins, permissions: [...tabs] });
}
