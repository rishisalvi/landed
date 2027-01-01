import { z } from 'zod';
import { Profile, emptyProfile } from './schema';

// Trusted contexts only (storage.local is locked by the worker). Files live under their own keys so
// profile saves don't rewrite megabytes.
// shortcut: base64 files share storage.local's 10 MB quota; move to IndexedDB if several large resumes hit it.

export const StoredFile = z.strictObject({ name: z.string(), mime: z.string(), dataB64: z.string() });
export type StoredFile = z.infer<typeof StoredFile>;

export async function loadProfile(): Promise<Profile> {
  const { profile } = await browser.storage.local.get('profile');
  if (profile === undefined) return emptyProfile();
  // Throws rather than replacing unreadable data with an empty profile (no silent data loss).
  return Profile.parse(profile);
}

export async function saveProfile(p: Profile): Promise<void> {
  await browser.storage.local.set({ profile: Profile.parse(p) });
}

export async function saveResumeFile(id: string, file: File): Promise<void> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const stored: StoredFile = { name: file.name, mime: file.type, dataB64: btoa(bin) };
  await browser.storage.local.set({ [`resumeFile:${id}`]: stored });
}

export async function loadResumeFile(id: string): Promise<File | null> {
  const raw = (await browser.storage.local.get(`resumeFile:${id}`))[`resumeFile:${id}`];
  if (raw === undefined) return null;
  const f = StoredFile.parse(raw);
  return new File([Uint8Array.from(atob(f.dataB64), (c) => c.charCodeAt(0))], f.name, { type: f.mime });
}

export const deleteResumeFile = (id: string) => browser.storage.local.remove(`resumeFile:${id}`);

// One transcript, stored beside the resume files so backups and wipes include it.
export const TRANSCRIPT_ID = '__transcript';
export const REFERENCES_ID = '__references';
// Documents that are one file for every application, by the field that asks for them.
export const DOC_FILES: Record<string, string> = { transcript_file: TRANSCRIPT_ID, references_file: REFERENCES_ID };
