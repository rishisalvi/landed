import { describe, expect, it } from 'vitest';
import type { FieldDescriptor } from '@/engine/types';
import { emptyProfile, type Profile, type Rule } from '@/profile/schema';
import { match } from '@/rules/match';
import { resolve, resolveForm, type ResolveCtx } from '@/rules/resolve';

const field = (label: string, extra: Partial<FieldDescriptor> = {}): FieldDescriptor => ({
  id: label, frameId: 0, label, type: 'text', required: 'no', currentValue: null, ...extra,
});

function setup(edit: (p: Profile) => void = () => {}, ctx: Partial<ResolveCtx> = {}) {
  const profile = emptyProfile();
  profile.contact.first_name = 'Jordan';
  profile.education_extras.gpa = '3.7';
  profile.links.website = 'https://jordanrivera.example.com';
  profile.links.github = 'https://github.com/jordan-rivera-example';
  profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: '', on_opt: false, stem_opt_eligible: false }];
  profile.rules.fields = { gpa: { policy: 'always' } };
  edit(profile);
  const resume = { education: [], experience: [], projects: [], awards: [], skills: {}, publications: [{ citation: 'Rivera J. Paper.', url: 'https://doi.example.org/123' }] };
  const full: ResolveCtx = { profile, resume, ...ctx };
  const run = (f: FieldDescriptor) => resolve(f, match(f), full);
  return { run, ctx: full };
}

describe('resolve: acceptance checks', () => {
  it('gpa: always fills an optional GPA; required_only leaves it blank', () => {
    expect(setup().run(field('GPA'))).toMatchObject({ kind: 'fill', value: '3.7' });
    const { run } = setup((p) => (p.rules.fields.gpa = { policy: 'required_only' }));
    expect(run(field('GPA'))).toMatchObject({ kind: 'skip' });
    expect(run(field('GPA', { required: 'yes' }))).toMatchObject({ kind: 'fill', value: '3.7' });
  });

  it('optional demographic questions are untouched; required ones decline; no decline option asks', () => {
    const { run } = setup();
    const opts = ['Male', 'Female', 'Decline to self-identify'];
    expect(run(field('Gender', { type: 'select', options: opts, required: 'no' }))).toMatchObject({ kind: 'skip', reason: expect.stringContaining('untouched') });
    expect(run(field('Gender', { type: 'select', options: opts, required: 'yes' }))).toEqual(expect.objectContaining({ kind: 'fill', value: 'Decline to self-identify' }));
    expect(run(field('Gender', { type: 'select', options: ['Male', 'Female'], required: 'yes' }))).toMatchObject({ kind: 'needs_user' });
    // No decline option on a required veteran question: "not a veteran", which I told Landed is true (2026-12-31).
    expect(run(field('Veteran status', { type: 'radio', options: ['I am a veteran', 'I am not a veteran'], required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'I am not a veteran' });
    expect(run(field('Gender', { type: 'select', options: opts, required: 'unknown' }))).toMatchObject({ kind: 'skip', flag: true });
  });

  it('a general always rule never applies to demographics; a named one does', () => {
    expect(setup((p) => (p.rules.default = 'always')).run(field('Gender', { type: 'select', options: ['Woman', 'Man', 'Decline'], required: 'no' }))).toMatchObject({ kind: 'skip' });
    const named = setup((p) => ((p.rules.fields.gender = { policy: 'always' }), (p.demographics.gender = 'Woman')));
    expect(named.run(field('Gender', { type: 'select', options: ['Woman', 'Man', 'Decline'], required: 'no' }))).toMatchObject({ kind: 'fill', value: 'Woman' });
    const group = setup((p) => ((p.rules.fields.demographics = { policy: 'always' }), (p.demographics.gender = 'Woman')));
    expect(group.run(field('Gender', { type: 'select', options: ['Woman', 'Man', 'Decline to self-identify'], required: 'yes' }))).toMatchObject({ value: 'Decline to self-identify' });
  });

  it('pronouns: never leaves a required question blank and flagged', () => {
    const { run } = setup((p) => (p.rules.fields.pronouns = { policy: 'never' }));
    expect(run(field('Pronouns', { required: 'yes', type: 'select', options: ['she/her', 'Prefer not to say'] }))).toMatchObject({ kind: 'skip', flag: true });
  });

  it('Portfolio before Website on the page: my website still goes in the Website box only', () => {
    const { ctx } = setup((p) => (p.rules.default = 'always'));
    const fields = [field('Portfolio'), field('Website')];
    const out = resolveForm(fields.map((f) => ({ field: f, match: match(f) })), ctx);
    expect(out[0]).toMatchObject({ kind: 'skip' });
    expect(out[1]).toMatchObject({ kind: 'fill', value: 'https://jordanrivera.example.com' });
  });

  it('website fields get my site; one link per form; never a publication URL', () => {
    const { ctx } = setup((p) => (p.rules.default = 'always'));
    const fields = [field('Website'), field('Portfolio URL'), field('Other link'), field('GitHub')];
    const out = resolveForm(fields.map((f) => ({ field: f, match: match(f) })), ctx);
    expect(out[0]).toMatchObject({ kind: 'fill', value: 'https://jordanrivera.example.com' });
    expect(out[1]).toMatchObject({ kind: 'skip' }); // portfolio falls back to the same site
    expect(out[2]).toMatchObject({ kind: 'skip' });
    expect(out[3]).toMatchObject({ kind: 'fill', value: 'https://github.com/jordan-rivera-example' });
    const pub = setup((p) => ((p.rules.default = 'always'), (p.links.website = 'https://doi.example.org/123')));
    const guarded = resolveForm([{ field: field('Website'), match: match(field('Website')) }], pub.ctx);
    expect(guarded[0]).toMatchObject({ kind: 'needs_user' });
  });

  it('opposite-meaning sponsorship questions never take the authorization value', () => {
    const { run } = setup((p) => (p.rules.default = 'always'));
    const yn = { type: 'radio' as const, options: ['Yes', 'No'], required: 'yes' as const };
    expect(run(field('Are you legally authorized to work in the United States?', yn))).toMatchObject({ value: 'Yes' });
    expect(run(field('Will you now or in the future require sponsorship to work in the US?', yn))).toMatchObject({ value: 'No' });
    expect(run(field('Can you work in the US without sponsorship?', yn))).toMatchObject({ value: 'Yes' });
  });

  it('sponsorship: unknown future answer asks instead of answering "no"', () => {
    const { run } = setup((p) => (p.eligibility[0]!.needs_sponsorship_future = null));
    expect(run(field('Will you now or in the future require sponsorship in the US?', { type: 'radio', options: ['Yes', 'No'], required: 'yes' }))).toMatchObject({ kind: 'needs_user' });
  });

  it('eligibility with no country in the question or job location: my only country, marked for review', () => {
    const { run } = setup();
    expect(run(field('Are you legally authorized to work?', { type: 'radio', options: ['Yes', 'No'], required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'Yes', review: true });
    const withJob = setup(() => {}, { jobCountry: 'United States' });
    expect(withJob.run(field('Are you legally authorized to work?', { type: 'radio', options: ['Yes', 'No'], required: 'yes' }))).toMatchObject({ value: 'Yes' });
  });
});

describe('resolve: rules', () => {
  const rule = (policy: Rule['policy'], value?: string): Rule => ({ policy, ...(value ? { value } : {}) });

  it('precedence: run > company > ATS > field > default', () => {
    const base = (p: Profile) => {
      p.contact.phone = '+1 555 010 0199';
      p.rules.fields.phone = rule('always', 'field');
      p.rules.ats.greenhouse = { phone: rule('always', 'ats') };
      p.rules.companies['Acme Corp'] = { phone: rule('always', 'company') };
    };
    const value = (ctx: Partial<ResolveCtx>) => (setup(base, ctx).run(field('Phone')) as { value?: string }).value;
    expect(value({})).toBe('field');
    expect(value({ ats: 'greenhouse' })).toBe('ats');
    expect(value({ ats: 'greenhouse', company: 'acme corp' })).toBe('company');
    expect(value({ ats: 'greenhouse', company: 'Acme Corp', runRules: { phone: rule('always', 'run') } })).toBe('run');
    expect(setup((p) => (p.contact.phone = '+1 555'), {}).run(field('Phone'))).toMatchObject({ kind: 'skip' }); // default required_only
  });

  it('when: gpa_at_least gates the rule', () => {
    const { run } = setup((p) => (p.rules.fields.gpa = { policy: 'always', when: { gpa_at_least: 3.8 } }));
    expect(run(field('GPA'))).toMatchObject({ kind: 'skip' });
  });

  it('never, ask, overwrite', () => {
    expect(setup((p) => (p.rules.fields.gpa = rule('never'))).run(field('GPA', { required: 'yes' }))).toMatchObject({ kind: 'skip', flag: true });
    expect(setup((p) => (p.rules.fields.gpa = rule('ask'))).run(field('GPA'))).toMatchObject({ kind: 'ask', suggested: '3.7' });
    expect(setup().run(field('GPA', { currentValue: '3.9' }))).toMatchObject({ kind: 'skip', flag: true, reason: expect.stringContaining('Kept') }); // kept, but it differs from 3.7
    expect(setup().run(field('GPA', { currentValue: '3.7' }))).toMatchObject({ kind: 'skip', reason: 'Already has a value' });
    expect(setup((p) => (p.rules.fields.gpa = { policy: 'always', overwrite: true })).run(field('GPA', { currentValue: '3.9' }))).toMatchObject({ kind: 'fill', value: '3.7' });
  });

  it('left-to-you and never-answered fields pause or wait for me', () => {
    const { run } = setup((p) => (p.rules.default = 'always'));
    expect(run(field('Signature', { required: 'yes' }))).toMatchObject({ kind: 'needs_user', pause: 'signature' });
    expect(run(field('Social Security Number'))).toMatchObject({ kind: 'needs_user', pause: 'sensitive_id' });
    expect(run(field('Current salary', { required: 'yes' }))).toMatchObject({ kind: 'needs_user' });
  });

  it('worked here before: asks when the company is on my resume', () => {
    const { ctx } = setup((p) => ((p.rules.default = 'always'), (p.common_answers.worked_here_before = false)), { company: 'Blue Heron Labs' });
    ctx.resume.experience.push({ company: 'Blue Heron Labs', title: 'Intern', location: '', start: '2022-05', end: '2022-08', current: false, bullets: [] });
    const f = field('Have you previously worked for this company?', { type: 'radio', options: ['Yes', 'No'] });
    expect(resolve(f, match(f), ctx)).toMatchObject({ kind: 'ask' });
  });

  it('custom field fills by its own rule; saved fuzzy match only suggests', () => {
    const custom = [{ key: 'highest_degree', label: 'Highest degree earned so far', synonyms: [], value: 'High school diploma' }];
    const { ctx } = setup((p) => ((p.custom_fields = custom), (p.rules.fields.highest_degree = { policy: 'always' })));
    const f = field('Highest degree earned so far', { type: 'select', options: ['High school diploma', "Bachelor's"] });
    expect(resolve(f, match(f, { custom }), ctx)).toMatchObject({ kind: 'fill', value: 'High school diploma' });

    const saved = [{ id: 'a', question: 'Why are you interested in this role at {{company}}?', answer: 'Because {{company}} builds maps.' }];
    const c2 = { ...ctx, saved, company: 'Acme', profile: { ...ctx.profile, rules: { ...ctx.profile.rules, default: 'always' as const } } };
    const exact = field('Why are you interested in this role at {{company}}?');
    expect(resolve(exact, match(exact, { saved }), c2)).toMatchObject({ kind: 'fill', value: 'Because Acme builds maps.' });
    const near = field('Why are you interested in the role at {{company}}?');
    expect(resolve(near, match(near, { saved }), c2)).toMatchObject({ kind: 'ask', suggested: 'Because Acme builds maps.' });
    expect(resolve(exact, match(exact, { saved }), { ...c2, company: undefined })).toMatchObject({ kind: 'skip' }); // token without a value
  });
});

describe('resolve: engine hooks', () => {
  it('resume upload fills from the stored file name', () => {
    const { ctx } = setup((p) => (p.rules.default = 'always'));
    const f = field('Resume/CV', { type: 'file', required: 'yes' });
    expect(resolve(f, match(f), { ...ctx, resumeFile: 'resume.pdf' })).toMatchObject({ kind: 'fill', value: 'resume.pdf' });
    expect(resolve(f, match(f), ctx)).toMatchObject({ kind: 'needs_user' }); // no stored file
  });

  it('coursework fills a multi-select from the list', () => {
    const { ctx } = setup((p) => ((p.rules.default = 'always'), (p.education_extras.coursework = ['Data Structures', 'Algorithms'])));
    const f = field('Relevant coursework', { type: 'multiselect', options: ['Algorithms', 'Data Structures', 'Databases'] });
    expect(resolve(f, match(f), ctx)).toMatchObject({ kind: 'fill', value: ['Data Structures', 'Algorithms'] });
  });

  it('one link per form holds across rescans', () => {
    const { ctx } = setup((p) => (p.rules.default = 'always'));
    const given = new Set<string>();
    expect(resolveForm([{ field: field('Website'), match: match(field('Website')) }], ctx, given)[0]).toMatchObject({ kind: 'fill' });
    expect(resolveForm([{ field: field('Other link'), match: match(field('Other link')) }], ctx, given)[0]).toMatchObject({ kind: 'skip' });
  });
});

describe('resolve: eligibility country names', () => {
  it('a profile block for "US" answers a question about "the United States", and the reverse', () => {
    const q = field('Are you legally authorized to work in the United States?', { type: 'radio', options: ['Yes', 'No'] });
    const { run } = setup((p) => ((p.rules.default = 'always'), (p.eligibility[0]!.country = 'US')));
    expect(run(q)).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(setup((p) => (p.rules.default = 'always')).run(field('Are you authorized to work in the US?', { type: 'radio', options: ['Yes', 'No'] }))).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('generic fallback: stricter limits on unknown sites', () => {
  const m = (confidence: number) => ({ field: 'first_name', confidence, source: 'fuzzy' as const, evidence: 'close to "First name"' });
  it('a 0.6 to 0.9 match fills with review on a known ATS, but is only a suggestion on an unknown site', () => {
    const known = setup(() => {}, { ats: 'greenhouse' }).ctx;
    const unknown = setup(() => {}, { ats: 'generic' }).ctx;
    expect(resolve(field('Your given name', { required: 'yes' }), m(0.75), known)).toMatchObject({ kind: 'fill', review: true });
    expect(resolve(field('Your given name', { required: 'yes' }), m(0.75), unknown)).toMatchObject({ kind: 'ask', suggested: 'Jordan' });
    expect(resolve(field('First name', { required: 'yes' }), m(0.95), unknown)).toMatchObject({ kind: 'fill', value: 'Jordan' });
  });
});

describe('values the site prefilled (Workday resume parsing)', () => {
  const { ctx } = setup();
  const m = { field: 'first_name', confidence: 1, source: 'adapter' as const, evidence: 'adapter' };
  it('a prefilled value that matches mine is kept silently', () => {
    expect(resolve(field('First name', { currentValue: 'jordan ' }), m, ctx)).toEqual({ kind: 'skip', reason: 'Already has a value' });
  });
  it('a prefilled value that differs is kept, never overwritten, and flagged with what my profile says', () => {
    expect(resolve(field('First name', { currentValue: 'Jordn' }), m, ctx)).toEqual({ kind: 'skip', flag: true, reason: 'Prefilled by the site as “Jordn”; your profile says “Jordan”. Kept: check it.' });
  });
});

describe('date formats', () => {
  it('fills a date in the format the field asks for', () => {
    const { ctx } = setup((p) => (p.availability.earliest_start = '2025-07-01'));
    const m = { field: 'earliest_start', confidence: 1, source: 'adapter' as const, evidence: 'adapter' };
    expect(resolve(field('Start date', { required: 'yes', dateFormat: 'MM/DD/YYYY' }), m, ctx)).toMatchObject({ kind: 'fill', value: '07/01/2025' });
    expect(resolve(field('Start date', { required: 'yes', dateFormat: 'DD/MM/YYYY' }), m, ctx)).toMatchObject({ kind: 'fill', value: '01/07/2025' });
    expect(resolve(field('Start date', { required: 'yes' }), m, ctx)).toMatchObject({ kind: 'fill', value: '2025-07-01' });
  });
});

describe('prefilled values that mean the same thing are not flagged', () => {
  const { ctx } = setup((p) => {
    p.contact.address.country = 'United States';
    p.contact.address.state = 'WA';
    p.contact.phone = '+1 555 010 0199';
  });
  const m = (field: string) => ({ field, confidence: 1, source: 'adapter' as const, evidence: 'adapter' });
  it.each([
    ['country', 'United States of America'],
    ['state', 'Washington'],
    ['phone', '(555) 010-0199'],
    ['location', 'Seattle, Washington, United States'],
  ])('%s prefilled as %s', (fieldId, have) => {
    expect(resolve(field('x', { type: 'combobox', currentValue: have }), m(fieldId), ctx)).toEqual({ kind: 'skip', reason: 'Already has a value' });
  });
  it('a year box gets only the year', () => {
    const { ctx: c } = setup((p) => (p.education_extras.graduation_date = '2025-05'));
    expect(resolve(field('To Year', { required: 'yes', datePart: 'year' }), m('graduation_date'), c)).toMatchObject({ kind: 'fill', value: '2025' });
  });
});

it('a prefilled degree that is the same degree is not flagged', () => {
  const { ctx } = setup();
  ctx.resume.education = [{ school: 'Lakeside University', degree: 'B.S.', majors: [], start: '', end: '2025-05', gpa: '' } as never];
  expect(resolve(field('Degree', { type: 'combobox', currentValue: 'Bachelors' }), { field: 'degree', confidence: 1, source: 'adapter', evidence: 'x' }, ctx)).toEqual({ kind: 'skip', reason: 'Already has a value' });
  expect(resolve(field('Degree', { type: 'combobox', currentValue: 'Masters' }), { field: 'degree', confidence: 1, source: 'adapter', evidence: 'x' }, ctx)).toMatchObject({ flag: true });
  expect(resolve(field('Degree', { type: 'combobox', currentValue: 'B.A.' }), { field: 'degree', confidence: 1, source: 'adapter', evidence: 'x' }, ctx)).toMatchObject({ flag: true });
});

describe('phone country code', () => {
  const m = { field: 'phone_country_code', confidence: 1, source: 'adapter' as const, evidence: 'x' };
  it('carries the country, so "+1" lists shared by 25 countries pick mine', () => {
    const { ctx } = setup((p) => ((p.contact.phone = '+1 555 010 0199'), (p.contact.address.country = 'United States')));
    expect(resolve(field('Country', { type: 'typeahead', required: 'yes' }), m, ctx)).toMatchObject({ kind: 'fill', value: 'United States +1' });
    expect(resolve(field('Country', { type: 'typeahead', currentValue: '+1' }), m, ctx)).toEqual({ kind: 'skip', reason: 'Already has a value' });
  });
  it('a bare code when no country is saved', () => {
    const { ctx } = setup((p) => ((p.contact.phone = '+44 20 7946 0000'), (p.contact.address.country = '')));
    expect(resolve(field('Country', { type: 'typeahead', required: 'yes' }), m, ctx)).toMatchObject({ kind: 'fill', value: '+44' });
  });
});

describe('work authorization when the question names no country', () => {
  const m = { field: 'authorized_to_work', confidence: 1, source: 'synonym' as const, evidence: 'work authorization question' };
  const q = field('Are you legally authorized to work in the country where this job is located?', { type: 'radio', required: 'yes', options: ['Yes', 'No'] });
  it("uses the job's country when the page shows it", () => {
    const { ctx } = setup(() => {}, { jobCountry: 'United States' });
    expect(resolve(q, m, ctx)).toMatchObject({ kind: 'fill', value: 'Yes', review: false });
  });
  it('with one saved country and no job country, fills it but asks me to check', () => {
    const { ctx } = setup();
    expect(resolve(q, m, ctx)).toMatchObject({ kind: 'fill', value: 'Yes', review: true });
  });
  it('with two saved countries and no job country, leaves it to me', () => {
    const { ctx } = setup((p) => p.eligibility.push({ country: 'Canada', authorized_to_work: false, needs_sponsorship_now: true, needs_sponsorship_future: true, visa_status: '', on_opt: false, stem_opt_eligible: false }));
    expect(resolve(q, m, ctx)).toMatchObject({ kind: 'needs_user' });
  });
});

describe('optional free-text questions stay out of my way', () => {
  it('an unmarked free-text box I have no answer for is skipped quietly, not flagged', () => {
    const { ctx } = setup();
    for (const label of ['Twitter', 'Additional information', 'If other, please specify', 'Current company'])
      expect(resolve(field(label, { type: 'textarea', required: 'unknown' }), null, ctx)).toEqual({ kind: 'skip', reason: 'Optional: skipped' });
  });
  it('an optional compensation box is skipped, a required one is left to me', () => {
    const { ctx } = setup();
    const m = { field: 'salary', confidence: 1, source: 'synonym' as const, evidence: 'x' };
    expect(resolve(field('Compensation expectations', { required: 'no' }), m, ctx)).toEqual({ kind: 'skip', reason: 'Optional: skipped' });
    expect(resolve(field('Compensation expectations', { required: 'yes' }), m, ctx)).toMatchObject({ kind: 'needs_user' });
  });
  it('a required box with no answer still needs me', () => {
    const { ctx } = setup();
    expect(resolve(field('Why us?', { type: 'textarea', required: 'yes' }), null, ctx)).toMatchObject({ kind: 'needs_user' });
  });
});

describe('phone type', () => {
  it('fills the saved phone type, Mobile unless changed', async () => {
    const { resolve } = await import('@/rules/resolve');
    const { emptyProfile, emptyResume } = await import('@/profile/schema');
    const p = emptyProfile();
    const d = resolve({ label: 'Phone Device Type', type: 'combobox', required: 'yes', id: 'x', frameId: 0, currentValue: null, options: ['Home', 'Home Cellular'] } as never, { field: 'phone_type', confidence: 1, source: 'adapter', evidence: '' }, { profile: p, resume: emptyResume(), saved: [] } as never);
    expect(d).toMatchObject({ kind: 'fill', value: 'Home Cellular' }); // Mobile, in this site's words
  });
});

describe('answers I gave myself during a pause', () => {
  it('an unmatched question or an attestation that now has a value is kept and no longer waits on me', async () => {
    const { resolve } = await import('@/rules/resolve');
    const { emptyProfile, emptyResume } = await import('@/profile/schema');
    const ctx = { profile: emptyProfile(), resume: emptyResume(), saved: [] } as never;
    const field = (label: string, type: string, currentValue: string | null) => ({ label, type, required: 'yes', id: 'x', frameId: 0, currentValue }) as never;
    expect(resolve(field('Do you hold a forklift license?', 'radio', 'No'), null, ctx)).toMatchObject({ kind: 'skip', reason: 'Already has a value' });
    expect(resolve(field('Do you hold a forklift license?', 'radio', null), null, ctx)).toMatchObject({ kind: 'needs_user' });
    const terms = { field: 'attestation', confidence: 0.9, source: 'synonym', evidence: '' } as never;
    expect(resolve(field('I agree to the Terms', 'checkbox', 'checked'), terms, ctx)).toMatchObject({ kind: 'skip', flag: true });
    expect(resolve(field('I agree to the Terms', 'checkbox', null), terms, ctx)).toMatchObject({ kind: 'fill', value: 'checked', review: true }); // required terms: ticked for me to check (2026-12-31)
    expect(resolve(field('By typing my name I electronically sign and agree', 'checkbox', null), terms, ctx)).toMatchObject({ kind: 'needs_user', pause: 'attestation' });
  });
});
