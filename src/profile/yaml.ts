import { parse, stringify } from 'yaml';
import { Profile } from './schema';

export type ImportResult = { ok: true; profile: Profile } | { ok: false; errors: string[] };

// Messages carry paths and types only, never values (hard rule 8).
export function profileFromYaml(text: string): ImportResult {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (e) {
    return { ok: false, errors: [`YAML syntax: ${(e as Error).message.split('\n')[0]}`] };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Top level must be a mapping'] };
  const doc = { ...(raw as Record<string, unknown>) };
  // profile.example.yaml has one `resume:` section; stored profiles keep one history per resume.
  if ('resume' in doc) {
    if ('resumes' in doc) return { ok: false, errors: ['Use either `resume` or `resumes`, not both'] };
    doc.resumes = [{ id: 'default', label: 'Default', resume: doc.resume ?? {} }];
    delete doc.resume;
  }
  const r = Profile.safeParse(doc);
  if (r.success) return { ok: true, profile: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
}

export const profileToYaml = (p: Profile) =>
  '# AutoApply profile export. Resume files are not included; re-add them on the Resumes tab.\n' + stringify(p);
