import { fillOne } from '@/engine/fill';
import type { FieldMatch } from '@/engine/types';
import type { Adapter } from '../types';

// Workday (*.myworkdayjobs.com), from real captures (fixtures/workday/notes.md). Every hook is a
// data-automation-id. Steps: My Information, My Experience, Application Questions, Voluntary
// Disclosures, (Self Identify), Review. The footer button is "pageFooterNextButton" on every step,
// including Review, where it reads "Submit": never trust the id alone. Sign-in has no capture yet,
// so the generic sign-in check covers it.
const FIELD: [RegExp, string][] = [
  [/^formField-legalName--firstName$/, 'first_name'],
  [/^formField-legalName--lastName$/, 'last_name'],
  [/^formField-addressLine1$/, 'street'],
  [/^formField-city$/, 'city'],
  [/^formField-countryRegion$/, 'state'],
  [/^formField-postalCode$/, 'postal_code'],
  [/^formField-country$/, 'country'],
  [/^formField-phoneNumber$/, 'phone'],
  [/^formField-countryPhoneCode$/, 'phone_country_code'],
  [/^formField-phoneType$/, 'phone_type'],
  [/^formField-source$/, 'how_did_you_hear'],
  [/^formField-candidateIsPreviousWorker$/, 'worked_here_before'],
  [/^formField-schoolName$/, 'school'],
  [/^formField-degree$/, 'degree'],
  [/^formField-fieldOfStudy$/, 'major'],
  [/^formField-gradeAverage$/, 'gpa'],
  [/^formField-firstYearAttended$/, 'edu_start'],
  [/^formField-lastYearAttended$/, 'edu_end'],
  [/^formField-jobTitle$/, 'exp_title'],
  [/^formField-companyName$/, 'exp_company'],
  [/^formField-location$/, 'exp_location'],
  [/^formField-startDate$/, 'exp_start'],
  [/^formField-endDate$/, 'exp_end'],
  [/^formField-currentlyWorkHere$/, 'exp_current'],
  [/^formField-roleDescription$/, 'exp_description'],
  [/^formField-linkedInAccount$/, 'linkedin'],
];
const hint = (field: string): FieldMatch => ({ field, confidence: 1, source: 'adapter', evidence: 'Workday field id' });

function active(doc: Document) {
  const li = doc.querySelector('[data-automation-id="progressBarActiveStep"]');
  const labels = li ? [...li.querySelectorAll('label')].map((l) => (l.textContent ?? '').trim()) : [];
  const m = labels.join(' ').match(/step (\d+) of (\d+)/i);
  return m ? { index: Number(m[1]), total: Number(m[2]), title: labels[labels.length - 1] ?? '' } : null;
}

export const workday: Adapter = {
  id: 'workday',
  matches: (url, doc) => /(^|\.)myworkdayjobs\.com$|(^|\.)myworkday\.com$/.test(url.hostname) && !!doc.querySelector('[data-automation-id]'),
  jobInfo: (doc) => ({
    role: doc.querySelector('[data-automation-id="jobTitleHeading"], [data-automation-id="jobPostingHeader"]')?.textContent?.trim() || undefined,
    company: (doc.querySelector('[data-automation-id="headerTitle"]')?.textContent ?? '').replace(/^\s*careers at\s+/i, '').trim() || undefined,
  }),
  refine: (f, el) => {
    if (el.closest('[data-automation-id="utilityMenuButton"], header, [data-automation-id="header"]')) return null; // language and account menus
    // The Resume/CV upload has no label of its own. A file already listed beside it (Use My Last Application,
    // or an earlier visit) counts as an answer, so it isn't uploaded twice.
    if (el.matches('input[type=file][data-automation-id="file-upload-input-ref"]')) {
      const zone = el.closest('[data-automation-id*="attachments" i], [data-automation-id^="formField-"], section, [role=group]') ?? el.parentElement?.parentElement;
      const listed = zone?.querySelector('[data-automation-id="file-upload-item"]')?.textContent?.trim();
      return { ...f, label: f.label || 'Resume/CV', hint: hint('resume_file'), ...(listed ? { currentValue: listed } : {}) };
    }
    const box = el.closest('[data-automation-id^="formField-"]')?.getAttribute('data-automation-id') ?? '';
    const hit = FIELD.find(([re]) => re.test(box));
    return hit ? { ...f, hint: hint(hit[1]) } : f;
  },
  // Search lists (Field of Study, How Did You Hear About Us?) only search when Enter is pressed; typing alone
  // shows categories. These pages have no <form>, and fill.ts never presses Enter inside one.
  fillStrategies: {
    typeahead: (el, item) => (el.matches('[data-uxi-widget-type="selectinput"]') ? fillOne(el, item, { enterToSearch: true }) : Promise.resolve(null)),
  },
  step: (doc) => {
    const a = active(doc);
    return a ? { index: a.index, total: a.total, isReview: /^review$/i.test(a.title) } : { index: 1, isReview: false };
  },
  classifyNav: (el, doc) => {
    if (el.getAttribute('data-automation-id') !== 'pageFooterNextButton') return 'other';
    const text = (el.textContent ?? '').trim();
    const a = active(doc);
    if (/submit/i.test(text) || (a && /^review$/i.test(a.title))) return 'submit';
    return /^(save and continue|next|continue)$/i.test(text) && a && a.index < a.total ? 'next' : 'unknown';
  },
};
