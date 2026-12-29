import type { FieldMatch } from '@/engine/types';
import type { Adapter } from '../types';
import { generic } from '../generic';

// Ashby (jobs.ashbyhq.com), from a real capture (fixtures/ashby/notes.md). Single-page app.
const SYSTEM: Record<string, string> = { _systemfield_name: 'full_name', _systemfield_email: 'email', _systemfield_resume: 'resume_file', _systemfield_location: 'location' };
const hint = (field: string): FieldMatch => ({ field, confidence: 1, source: 'adapter', evidence: 'Ashby system field' });

export const ashby: Adapter = {
  id: 'ashby',
  matches: (url, doc) => url.hostname === 'jobs.ashbyhq.com' && !!doc.querySelector('[data-field-path^="_systemfield_"], [class*="ashby-application-form"]'),
  jobInfo: (doc) => ({
    role: doc.querySelector('h1')?.textContent?.trim() || undefined,
    company: doc.title.match(/ @ (.+)$/)?.[1]?.trim() || undefined, // "<role> @ <company>"
    description: generic.jobInfo(doc).description,
  }),
  refine: (f, el) => {
    // "Autofill from resume" lets Ashby rewrite other answers from its own parse: never upload there.
    if (el.closest('[class*="ashby-application-form-autofill"]')) return null;
    const path = el.closest('[data-field-path]')?.getAttribute('data-field-path') ?? '';
    const out = SYSTEM[path] ? { ...f, hint: hint(SYSTEM[path]) } : f;
    // The date picker's text box takes MM/DD/YYYY (the format seen in the capture).
    return (el as HTMLInputElement).placeholder === 'Pick date...' ? { ...out, dateFormat: 'MM/DD/YYYY' } : out;
  },
  classifyNav: (el) => (/^\s*submit application\s*$/i.test(el.textContent ?? '') ? 'submit' : 'other'),
};
