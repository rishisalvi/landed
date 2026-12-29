import { z } from 'zod';

// The application log, in storage.local under `applications`. Local only (hard rule 8).
export const STATUSES = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'] as const;
export const Application = z.strictObject({
  id: z.string(),
  company: z.string().default(''),
  role: z.string().default(''),
  url: z.string(),
  date: z.string(), // YYYY-MM-DD
  ats: z.string().default(''),
  resumeId: z.string().default(''),
  resumeLabel: z.string().default(''),
  answers: z.array(z.strictObject({ label: z.string(), value: z.string() })).default([]),
  status: z.enum(STATUSES).default('applied'),
  notes: z.string().default(''),
  confirmed: z.boolean().default(false), // detected from a confirmation page, not marked by hand
});
export type Application = z.infer<typeof Application>;
const Applications = z.array(Application);

// Text on the page after submitting. Checked only in a tab whose run reached review.
const CONFIRM = /\b(thank(s| you) for (applying|your application|submitting)|application (has been |was )?(received|submitted|sent)|(we('ve| have)|we) received your application|you('ve| have) (successfully )?applied|successfully (applied|submitted))\b/i;
export const isConfirmation = (text: string) => CONFIRM.test(text);

export function jobKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname.replace(/\/(apply|application)\/?$/i, '').replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return url;
  }
}
const norm = (s?: string) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function findDuplicate(apps: Application[], job: { url: string; company?: string; role?: string }): Application | undefined {
  const k = jobKey(job.url);
  return apps.find(
    (a) => a.status !== 'withdrawn' && (jobKey(a.url) === k || (!!norm(job.company) && !!norm(job.role) && norm(a.company) === norm(job.company) && norm(a.role) === norm(job.role))),
  );
}

// RFC 4180, plus a leading ' on cells a spreadsheet would run as a formula.
const cell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) || safe !== v ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(apps: Application[]): string {
  const head = ['date', 'company', 'role', 'status', 'ats', 'resume', 'url', 'notes', 'answers'];
  const rows = apps.map((a) => [a.date, a.company, a.role, a.status, a.ats, a.resumeLabel, a.url, a.notes, a.answers.map((x) => `${x.label}: ${x.value}`).join('\n')].map(cell).join(','));
  return [head.join(','), ...rows].join('\r\n') + '\r\n';
}

export async function loadApplications(): Promise<Application[]> {
  const raw = (await browser.storage.local.get('applications')).applications;
  return raw === undefined ? [] : Applications.parse(raw);
}
export const saveApplications = (list: Application[]) => browser.storage.local.set({ applications: Applications.parse(list) });
