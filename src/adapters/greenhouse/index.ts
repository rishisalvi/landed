import type { FieldMatch } from '@/engine/types';
import type { Adapter } from '../types';
import { generic } from '../generic';

// Greenhouse job boards (job-boards.greenhouse.io and boards.greenhouse.io), from a real capture
// (fixtures/greenhouse/notes.md). Single page; react-select dropdowns; intl-tel-input phone.
const HINTS: Record<string, string> = {
  first_name: 'first_name', last_name: 'last_name', email: 'email', phone: 'phone',
  country: 'phone_country_code', // "Country" sits in the Phone fieldset and shows "+1"
  resume: 'resume_file', cover_letter: 'cover_letter', // their labels just say "Attach"
  'candidate-location': 'location', gender: 'gender', hispanic_ethnicity: 'hispanic_latino', veteran_status: 'veteran_status', disability_status: 'disability_status',
};
const hint = (field: string): FieldMatch => ({ field, confidence: 1, source: 'adapter', evidence: 'Greenhouse field id' });

export const greenhouse: Adapter = {
  id: 'greenhouse',
  matches: (url, doc) => /(^|\.)greenhouse\.io$/.test(url.hostname) && !!doc.querySelector('#application-form, form.application--form'),
  jobInfo: (doc) => ({
    role: doc.querySelector('.job__title h1, h1')?.textContent?.trim() || undefined,
    // "Planet Logo", or the page title "Job Application for <role> at <company>".
    company: doc.querySelector('img[alt$=" Logo"]')?.getAttribute('alt')?.replace(/ Logo$/, '') || doc.title.match(/ at (.+)$/)?.[1]?.trim() || undefined,
    description: doc.querySelector('.job__description')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 12_000) || generic.jobInfo(doc).description,
  }),
  refine: (f, el) => {
    if (el.closest('.iti__dropdown-content, .iti__search-input') || el.matches('.iti__search-input')) return null; // the phone country picker's own search box
    const id = el.id;
    return HINTS[id] ? { ...f, hint: hint(HINTS[id]) } : f;
  },
  classifyNav: (el) => (el.closest('#application-form, form.application--form') && el.matches('button[type=submit]') ? 'submit' : 'other'),
};
