import { describe, expect, it } from 'vitest';
import { Application, findDuplicate, isConfirmation, jobKey, toCsv } from '@/tracker/log';

const app = (o: Partial<Application> = {}): Application =>
  Application.parse({ id: 'a1', company: 'Example Co', role: 'Engineer', url: 'https://boards.greenhouse.io/example/jobs/123', date: '2026-12-01', ats: 'greenhouse', resumeLabel: 'Backend', ...o });

describe('confirmation detection', () => {
  it.each([
    'Thank you for applying to Example Co!',
    'Your application has been submitted.',
    "We've received your application and will be in touch.",
    'Application received',
    'Thanks for your application',
  ])('"%s" is a confirmation', (t) => expect(isConfirmation(t)).toBe(true));
  it.each(['Apply for this job', 'Submit your application', 'Review your application before submitting', 'Thank you for your interest. Please fill in the form below.'])('"%s" is not', (t) =>
    expect(isConfirmation(t)).toBe(false));
});

describe('duplicates', () => {
  it('matches the same job ignoring query strings, fragments, trailing slashes and /apply', () => {
    expect(jobKey('https://boards.greenhouse.io/example/jobs/123?gh_src=x#app')).toBe(jobKey('https://boards.greenhouse.io/example/jobs/123/'));
    expect(jobKey('https://jobs.lever.co/example/abc/apply')).toBe(jobKey('https://jobs.lever.co/example/abc'));
    expect(findDuplicate([app()], { url: 'https://boards.greenhouse.io/example/jobs/123?x=1' })?.id).toBe('a1');
  });
  it('matches the same company and role on another URL, case and spacing ignored', () => {
    expect(findDuplicate([app()], { url: 'https://example.com/careers/9', company: ' example co', role: 'ENGINEER' })?.id).toBe('a1');
    expect(findDuplicate([app()], { url: 'https://example.com/careers/9', company: 'Example Co', role: 'Designer' })).toBeUndefined();
  });
  it('a withdrawn application does not warn', () => expect(findDuplicate([app({ status: 'withdrawn' })], { url: app().url })).toBeUndefined());
});

describe('CSV export', () => {
  it('quotes commas, quotes and newlines, and neutralizes spreadsheet formulas', () => {
    const csv = toCsv([app({ company: 'Acme, "Inc"', notes: 'line1\nline2', role: '=HYPERLINK("http://evil")', answers: [{ label: 'Why?', value: 'Because' }] })]);
    const [head, row] = csv.split('\r\n');
    expect(head).toBe('date,company,role,status,ats,resume,url,notes,answers');
    expect(row).toContain('"Acme, ""Inc"""');
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain('"line1\nline2"');
    expect(csv).toContain('Why?: Because');
  });
});
