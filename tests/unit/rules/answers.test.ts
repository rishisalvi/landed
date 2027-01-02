import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldDescriptor } from '@/engine/types';
import { emptyProfile } from '@/profile/schema';
import { match } from '@/rules/match';
import { resolve, resolveForm, type ResolveCtx } from '@/rules/resolve';
import { matchOption } from '@/rules/options';

const field = (label: string, extra: Partial<FieldDescriptor> = {}): FieldDescriptor => ({ id: label, frameId: 0, label, type: 'text', required: 'yes', currentValue: null, ...extra });
const ctx = (): ResolveCtx => {
  const profile = emptyProfile();
  const resume = {
    education: [{ school: 'Lakeside University', degree: 'Bachelor of Science', majors: ['Mechanical Engineering & Applied Sciences', 'Chemistry'], minors: [], start: '2024-08', end: '2028-05', expected: true, gpa: '', activities: [], location: '' }],
    experience: [], projects: [], awards: [], skills: {}, publications: [],
  } as never;
  return { profile, resume, saved: [], ats: 'greenhouse' };
};
const run = (f: FieldDescriptor) => resolve(f, match(f), ctx());
const radio = (label: string, options: string[]) => field(label, { type: 'radio', options });
const select = (label: string, options: string[]) => field(label, { type: 'select', options });

describe('my standard answers', () => {
  it.each([
    'Do you meet the minimum qualifications for this role?',
    'Are you qualified for this position?',
    'Do you meet all of the basic qualifications listed above?',
    'Do you possess the required qualifications?',
  ])('"%s" → Yes', (label) => {
    expect(run(radio(label, ['Yes', 'No']))).toMatchObject({ kind: 'fill', value: 'Yes' });
  });

  it('highest degree completed → high school diploma, in the site’s words', () => {
    expect(run(select('What is the highest level of education you have completed?', ['High School Diploma / GED', "Bachelor's Degree", "Master's Degree"]))).toMatchObject({ kind: 'fill', value: 'High School Diploma / GED' });
    expect(run(select('Highest degree obtained', ['High school or equivalent', 'Associate', 'Bachelor']))).toMatchObject({ kind: 'fill', value: 'High school or equivalent' });
    expect(run(field('Highest degree earned'))).toMatchObject({ kind: 'fill', value: 'High school diploma' });
  });

  it('years of experience → the 1–3 year option, however the site splits it', () => {
    expect(run(select('How many years of professional experience do you have?', ['Less than 1 year', '1-2 years', '3-5 years', '5+ years']))).toMatchObject({ kind: 'fill', value: '1-2 years' });
    expect(run(select('Years of experience', ['0-1', '1-3', '3-5', '5+']))).toMatchObject({ kind: 'fill', value: '1-3' });
    expect(run(select('Total years of work experience', ['None', '1 to 3 years', '4 to 6 years']))).toMatchObject({ kind: 'fill', value: '1 to 3 years' });
    expect(run(field('Years of experience', { type: 'number' }))).toMatchObject({ kind: 'fill', value: '2' });
    expect(run(field('How many years of experience do you have with Rust?')).kind).not.toBe('fill'); // a skill, not my total
  });

  it('internship experience → Yes', () => {
    expect(run(radio('Have you had any previous internship experience?', ['Yes', 'No']))).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(run(radio('Have you completed an internship?', ['Yes', 'No']))).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('major', () => {
  it('typed: both majors, separated by a semicolon', () => {
    expect(run(field('Major'))).toMatchObject({ kind: 'fill', value: 'Mechanical Engineering & Applied Sciences; Chemistry' });
  });
  it('a list: EECS in whatever wording the list uses', () => {
    expect(run(select('Field of study', ['Computer Science', 'Mechanical Engineering & Applied Science', 'Chemistry']))).toMatchObject({ kind: 'fill', value: 'Mechanical Engineering & Applied Science' });
    expect(run(select('Major', ['Computer Science', 'Mechanical Engineering and Applied Sciences']))).toMatchObject({ kind: 'fill', value: 'Mechanical Engineering and Applied Sciences' });
  });
  it('a list without EECS: Computer Science', () => {
    expect(run(select('Major', ['Chemistry', 'Computer Science', 'Mechanical Engineering']))).toMatchObject({ kind: 'fill', value: 'Computer Science' });
  });
  it('a list we only see after searching (Workday): EECS first, Computer Science as the fallback', () => {
    expect(run(field('Field of Study', { type: 'typeahead' }))).toMatchObject({ kind: 'fill', value: 'Mechanical Engineering & Applied Sciences', alternatives: ['Computer Science'] });
  });
});

describe('OPT, AI screening and languages', () => {
  const withElig = (): ResolveCtx => {
    const c = ctx();
    c.profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: '', on_opt: false, stem_opt_eligible: false }];
    return c;
  };
  const yesNo = ['Select One', 'Yes', 'No'];
  it('OPT questions → No, from my saved work-authorization answers', () => {
    const now = select('Are you currently in a period of Optional Practical Training (OPT)?', yesNo);
    expect(match(now)?.field).toBe('on_opt');
    expect(resolve(now, match(now), withElig())).toMatchObject({ kind: 'fill', value: 'No' });
    const stem = select('Are you eligible for a 24-month OPT extension based upon a US degree in STEM?', yesNo);
    expect(match(stem)?.field).toBe('stem_opt_eligible');
    expect(resolve(stem, match(stem), withElig())).toMatchObject({ kind: 'fill', value: 'No' });
  });
  it('AI screening consent → Yes, I opt-in', () => {
    const f = select(
      'As part of the recruiting process, KLA Corporation may use artificial intelligence to match your candidate information to the requirements of the role you have applied for. All selection decisions will always be made by a member of the hiring team. As a candidate, you can choose to opt out of the use of artificial intelligence, and this will not negatively impact your application.',
      ['Select One', 'Yes, I opt-in', 'No, I opt-out'],
    );
    expect(match(f)?.field).toBe('ai_screening_consent');
    expect(run(f)).toMatchObject({ kind: 'fill', value: 'Yes, I opt-in' });
  });
  it('a Languages block: English, fluent, top proficiency in the site’s words; only inside Languages', () => {
    const inLang = (label: string, extra: Partial<FieldDescriptor>) => field(label, { section: 'Languages', repeatIndex: 0, ...extra });
    expect(run(inLang('Language', { type: 'combobox', options: ['Danish', 'Dutch', 'English', 'Estonian'] }))).toMatchObject({ kind: 'fill', value: 'English' });
    expect(run(inLang('I am fluent in this language.', { type: 'checkbox' }))).toMatchObject({ kind: 'fill', value: 'checked' });
    for (const skill of ['Listening', 'Reading', 'Speaking', 'Writing'])
      expect(run(inLang(skill, { type: 'combobox', options: ['Beginner', 'Intermediate', 'Advanced', 'Native or Bilingual'] }))).toMatchObject({ kind: 'fill', value: 'Native or Bilingual' });
    expect(match(field('Reading', { section: 'Application Questions' }))?.field).not.toBe('language_level');
    // No native option: fluent.
    expect(run(inLang('Speaking', { type: 'combobox', options: ['Basic', 'Conversational', 'Fluent'] }))).toMatchObject({ kind: 'fill', value: 'Fluent' });
  });
});

describe('how did you hear about us: the company website, then the company, then LinkedIn', () => {
  const label = 'How did you hear about us?';
  const at = (company: string) => { const c = ctx(); c.company = company; return c; };
  it.each([
    [['LinkedIn', 'Indeed', 'Company Website', 'Referral'], 'Company Website'],
    [['Glassdoor', 'Website', 'Other'], 'Website'],
    [['Job board', 'Company careers site', 'LinkedIn'], 'Company careers site'],
    [['Corporate Websites', 'Job Boards', 'Social Media'], 'Corporate Websites'],
    [['Indeed', 'Acme Careers', 'LinkedIn', 'Acme Employee Referral'], 'Acme Careers'],
    [['Indeed', 'ACME.COM', 'LinkedIn'], 'ACME.COM'],
    [['Handshake', 'LinkedIn', 'Indeed', 'Other'], 'LinkedIn'],
    [['Handshake', 'LinkedIn Jobs', 'Other website'], 'LinkedIn Jobs'],
    [['Job Board - Indeed', 'Social Media - LinkedIn', 'Employee Referral'], 'Social Media - LinkedIn'],
  ])('%j → %s', (options, want) => {
    expect(resolve(select(label, options), match(select(label, options)), at('Acme Inc.'))).toMatchObject({ kind: 'fill', value: want });
  });
  it('a list seen only while filling: LinkedIn as the typed fallback', () => {
    expect(run(field('How Did You Hear About Us?', { type: 'typeahead' }))).toMatchObject({ kind: 'fill', value: 'LinkedIn' });
  });
  it('a text box: LinkedIn', () => {
    expect(run(field(label))).toMatchObject({ kind: 'fill', value: 'LinkedIn' });
  });
  it('none of them in the list: left to me', () => {
    expect(run(select(label, ['Handshake', 'Indeed', 'Other']))).toMatchObject({ kind: 'needs_user' });
  });
});

describe('age and termination', () => {
  const adult = () => { const c = ctx(); c.profile.age.over_18 = true; return c; };
  it('"at least 18 … work permit" is an age question, answered Yes (not inverted work authorization)', () => {
    const f = radio('Are you at least 18 years of age? (If not you may be required to furnish a work permit).', ['Yes', 'No']);
    expect(match(f)?.field).toBe('over_18');
    expect(resolve(f, match(f), adult())).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it.each([
    'Have you ever been terminated or resigned in lieu of termination?',
    'Have you ever been fired or asked to resign from a job?',
    'Have you ever been discharged from employment?',
  ])('"%s" → No', (label) => {
    expect(run(radio(label, ['Yes', 'No']))).toMatchObject({ kind: 'fill', value: 'No' });
  });
});

describe('disability: No; dates: today', () => {
  const CC305 = ['Yes, I have a disability (or previously had a disability)', 'No, I do not have a disability and have not had one in the past', 'I do not want to answer'];
  it.each([
    ['Please check one of the boxes below:', 'Voluntary Self-Identification of Disability', true],
    ['Do you have a disability?', undefined, false],
  ])('"%s" → No (required or not)', (label, section, req) => {
    const f = radio(label, CC305);
    const g = { ...f, required: req ? 'yes' as const : 'no' as const, ...(section ? { section } : {}) };
    expect(match(g)?.field).toBe('disability_status');
    expect(run(g)).toMatchObject({ kind: 'fill', value: 'No, I do not have a disability and have not had one in the past' });
  });

  afterEach(() => vi.useRealTimers());
  it.each([
    ["Today's Date", 'text', '12/29/2026'],
    ['Date', 'date', '2026-12-29'],
    ['Current date', 'text', '12/29/2026'],
  ])('"%s" (%s) → today', (label, type, want) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0));
    expect(run(field(label, { type: type as never }))).toMatchObject({ kind: 'fill', value: want });
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0)); // the next day, the next date
    expect(run(field(label, { type: type as never }))).toMatchObject({ kind: 'fill', value: want.replace('29', '30') });
  });
  it('Workday split date boxes: month, day, year of today', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0));
    const part = (datePart: 'month' | 'day' | 'year') => run(field('Date', { datePart } as never));
    expect([part('month'), part('day'), part('year')].map((d) => (d as { value: string }).value)).toEqual(['12', '29', '2026']);
  });
  it('other dates are not today', () => {
    for (const l of ['Start date', 'Date of birth', 'Graduation date', 'Date available']) expect(match(field(l))?.field).not.toBe('todays_date');
  });
});

describe('answers I gave before', () => {
  it('a blank profile answer uses my last answer to the same question', () => {
    const c = ctx();
    c.saved = [{ id: 's1', question: 'Are you willing to relocate?', answer: 'Yes', learned: true }];
    const f = radio('Are you willing to relocate?', ['Yes', 'No']);
    expect(resolve(f, match(f, { saved: c.saved }), c)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('never for sensitive questions', () => {
    const c = ctx();
    c.saved = [{ id: 's1', question: 'Are you Hispanic or Latino?', answer: 'No', learned: true }];
    const f = radio('Are you Hispanic or Latino?', ['Yes', 'No']);
    expect(resolve(f, match(f, { saved: c.saved }), c)).not.toMatchObject({ kind: 'fill', value: 'No' });
  });
});

describe('a saved answer to a similar question', () => {
  const c = () => { const x = ctx(); x.saved = [{ id: 't', question: 'Do you have reliable transportation?', answer: 'Yes' }]; return x; };
  it('a choice that is one of the options: filled, for me to check', () => {
    const f = radio('Do you have reliable transportation to the office?', ['Yes', 'No']);
    expect(resolve(f, match(f, { saved: c().saved }), c())).toMatchObject({ kind: 'fill', value: 'Yes', review: true });
  });
  it('typed text: still only a suggestion', () => {
    const f = field('Do you have reliable transportation to the office?');
    expect(resolve(f, match(f, { saved: c().saved }), c())).toMatchObject({ kind: 'ask' });
  });
});

describe('past jobs and degrees', () => {
  const withHistory = (policy: 'always' | 'required_only') => {
    const c = ctx();
    c.profile.rules.default = policy;
    (c.resume as { experience: unknown[] }).experience = [{ company: 'Northwind', title: 'Intern', location: 'Austin, TX', start: '2025-06', end: '2025-08', current: false, bullets: ['Built a thing', 'Shipped another'] }];
    return c;
  };
  const inExp = (label: string, extra: Partial<FieldDescriptor> = {}) => field(label, { section: 'Work Experience 1', repeatIndex: 0, ...extra });
  const inEdu = (label: string, extra: Partial<FieldDescriptor> = {}) => field(label, { section: 'Education 1', repeatIndex: 0, ...extra });
  it.each(['always', 'required_only'] as const)('role description is always filled, as bullets (default %s)', (policy) => {
    const f = inExp('Role Description', { type: 'textarea', required: 'no' });
    expect(resolve(f, match(f), withHistory(policy))).toMatchObject({ kind: 'fill', value: '• Built a thing\n• Shipped another' });
  });
  it('bullets in a one-line box are spaced, and a bullet typed with its own mark is not doubled', () => {
    const c = withHistory('always');
    (c.resume as { experience: { bullets: string[] }[] }).experience[0]!.bullets = ['• Built a thing', '- Shipped another'];
    const at = (type: FieldDescriptor['type']) => { const f = inExp('Job duties', { type }); return resolve(f, match(f), c); };
    expect(at('textarea')).toMatchObject({ kind: 'fill', value: '• Built a thing\n• Shipped another' });
    expect(at('richtext')).toMatchObject({ kind: 'fill', value: '• Built a thing\n• Shipped another' });
    expect(at('text')).toMatchObject({ kind: 'fill', value: '• Built a thing • Shipped another' });
  });
  it('a role description longer than the box allows is cut at a whole bullet', () => {
    const c = withHistory('always');
    (c.resume as { experience: { bullets: string[] }[] }).experience[0]!.bullets = ['a'.repeat(30), 'b'.repeat(30)];
    const f = inExp('Role Description', { type: 'textarea', required: 'no', maxLength: 40 });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: '• ' + 'a'.repeat(30) });
  });
  it('job location: only when required, even with "always"', () => {
    const c = withHistory('always');
    expect(resolve(inExp('Location', { required: 'no' }), match(inExp('Location')), c)).toMatchObject({ kind: 'skip' });
    expect(resolve(inExp('Location', { required: 'unknown' }), match(inExp('Location')), c)).toMatchObject({ kind: 'skip' });
  });
  it.each(['Start date', 'End date'])('degree %s: filled even when optional (the whole education section, my call 2026-12-31)', (label) => {
    expect(resolve(inEdu(label, { required: 'no' }), match(inEdu(label)), withHistory('required_only')).kind).toBe('fill');
  });
  it('job location when required: filled', () => {
    expect(resolve(inExp('Location', { required: 'yes' }), match(inExp('Location')), withHistory('always'))).toMatchObject({ kind: 'fill', value: 'Austin, TX' });
  });
});

describe('work authorization asked as a status', () => {
  const OPTS = ['US Citizen / Permanent Resident', 'H-1B', 'F-1 OPT / STEM OPT', 'TN', 'Other (please share more details below)'];
  const c = (visa: string) => { const x = ctx(); x.profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: visa, on_opt: false, stem_opt_eligible: false }]; return x; };
  it.each([['US Citizen', 'US Citizen / Permanent Resident'], ['Permanent resident', 'US Citizen / Permanent Resident'], ['H-1B', 'H-1B'], ['F-1 OPT', 'F-1 OPT / STEM OPT']])('my status %s → %s', (visa, want) => {
    const f = radio('What is your current US work authorization?', OPTS);
    expect(resolve(f, match(f), c(visa))).toMatchObject({ kind: 'fill', value: want });
  });
  it('no saved status: left to me, never inferred from "authorized"', () => {
    const f = radio('What is your current US work authorization?', OPTS);
    expect(resolve(f, match(f), c(''))).toMatchObject({ kind: 'needs_user' });
  });
  it('a yes/no authorization question is unchanged', () => {
    const f = radio('Are you legally authorized to work in the United States?', ['Yes', 'No']);
    expect(resolve(f, match(f), c(''))).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('yes/no questions answered from what I already have', () => {
  const at = (mod: (c: ResolveCtx) => void) => { const c = ctx(); mod(c); return (f: FieldDescriptor) => resolve(f, match(f), c); };
  const yn = (label: string) => radio(label, ['Yes', 'No']);

  it('worked here before: No when the company is not on my resume', () => {
    const r = at((c) => (c.company = 'Revolution Medicines'));
    expect(r(yn('Have you ever worked for Revolution Medicines as a full time employee?'))).toMatchObject({ kind: 'fill', value: 'No' });
    const none = at(() => {}); // company unknown: can't tell
    expect(none(yn('Have you ever worked for Revolution Medicines as a full time employee?')).kind).toBe('needs_user');
  });

  it.each([
    ['San Jose, CA', 'Are you local to the San Francisco Bay Area?', 'Yes'],
    ['Springfield, IL', 'Do you currently live within commuting distance of Redwood City?', null],
    ['Austin, TX', 'Are you local to the San Francisco Bay Area?', 'No'],
    ['Brooklyn, NY', 'Are you currently located in the New York City area?', 'Yes'],
    ['Austin, TX', 'Are you based in Austin?', 'Yes'],
  ])('lives in %s: "%s" → %s', (loc, label, want) => {
    const d = at((c) => { const [city, state] = loc.split(', '); Object.assign(c.profile.contact.address, { city, state }); })(yn(label));
    if (want) expect(d).toMatchObject({ kind: 'fill', value: want });
    else expect(d.kind).toBe('needs_user');
  });

  it.each([
    [['hybrid'], 'Are you willing to work at least three days in office at our headquarters located in Redwood City?', 'Yes'],
    [['onsite'], 'Are you able to work onsite 5 days a week?', 'Yes'],
    [['remote'], 'Are you comfortable working in the office 3 days per week?', 'No'],
    [[], 'Are you willing to work in person?', null],
  ] as const)('work modes %j: "%s" → %s', (modes, label, want) => {
    const d = at((c) => (c.profile.availability.work_modes = [...modes]))(yn(label));
    if (want) expect(d).toMatchObject({ kind: 'fill', value: want });
    else expect(d.kind).toBe('needs_user');
  });
});

describe('more yes/no questions', () => {
  const yn = (label: string) => radio(label, ['Yes', 'No']);
  const with_ = (mod: (c: ResolveCtx) => void, label: string) => { const c = ctx(); mod(c); const f = yn(label); return resolve(f, match(f), c); };
  it.each([
    'Are you currently enrolled in a degree program?',
    'Are you a current student?',
    'Are you currently pursuing a bachelor’s degree?',
    'Are you currently enrolled as a full-time student?',
    'Are you returning to school after this internship?',
  ])('"%s" → Yes while my degree is in progress', (label) => {
    expect(with_(() => {}, label)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('No once every degree is finished; asked with no schools', () => {
    const done = (c: ResolveCtx) => ((c.resume as { education: { end: string; expected: boolean }[] }).education = [{ ...(c.resume as never as { education: object[] }).education[0], end: '2020-05', expected: false } as never]);
    expect(with_(done, 'Are you currently enrolled in a degree program?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(with_((c) => ((c.resume as { education: unknown[] }).education = []), 'Are you a current student?').kind).toBe('needs_user');
  });
  it.each([
    [25, 'Are you willing to travel up to 25% of the time?', 'Yes'],
    [10, 'Are you able to travel up to 50%?', 'No'],
    [10, 'Are you willing to travel for work?', 'Yes'],
    [0, 'Are you willing to travel for work?', 'No'],
    [null, 'Are you willing to travel?', null],
  ] as const)('travel %s%%: "%s" → %s', (pct, label, want) => {
    const d = with_((c) => (c.profile.availability.travel_percent = pct), label);
    if (want) expect(d).toMatchObject({ kind: 'fill', value: want });
    else expect(d.kind).toBe('needs_user');
  });
});

describe('questions asked the other way round', () => {
  it.each([
    'Can you work in the US without sponsorship?',
    'Are you able to work in the United States without visa sponsorship?',
    'Are you authorized to work in the US without requiring sponsorship now or in the future?',
  ])('"%s" → Yes when I need no sponsorship', (label) => {
    const c = ctx();
    c.profile.eligibility = [{ country: 'US', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false } as never];
    const f = radio(label, ['Yes', 'No']);
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('dates asked as yes/no', () => {
  const at = (mod: (c: ResolveCtx) => void, label: string) => { const c = ctx(); mod(c); const f = radio(label, ['Yes', 'No']); return resolve(f, match(f), c); };
  it.each([
    ['2027-05', 'Are you available to start in May 2027?', 'Yes'],
    ['2027-06', 'Are you available to start in May 2027?', 'No'],
    ['2027-01', 'Can you start by June 1, 2027?', 'Yes'],
  ])('start %s: "%s" → %s', (start, label, want) => {
    expect(at((c) => (c.profile.availability.earliest_start = start), label)).toMatchObject({ kind: 'fill', value: want });
  });
  it.each([
    ['Are you graduating in 2028?', 'Yes'],
    ['Will you graduate in 2027?', 'No'],
    ['Is your expected graduation date between December 2027 and June 2028?', 'Yes'],
  ])('graduating 2028-05: "%s" → %s', (label, want) => {
    expect(at(() => {}, label)).toMatchObject({ kind: 'fill', value: want });
  });
});

describe('answers I save once', () => {
  const at = (mod: (c: ResolveCtx) => void, label: string) => { const c = ctx(); mod(c); const f = radio(label, ['Yes', 'No']); return resolve(f, match(f), c); };
  const ca = (k: string, v: boolean) => (c: ResolveCtx) => ((c.profile.common_answers as Record<string, unknown>)[k] = v);
  it.each([
    ['drivers_license', 'Do you have a valid driver’s license?'],
    ['background_check', 'Are you able to pass a background check?'],
    ['background_check', 'Are you willing to undergo a background check and drug screening?'],
    ['security_clearance', 'Do you hold an active security clearance?'],
    ['non_compete', 'Are you subject to a non-compete agreement?'],
    ['non_compete', 'Are you bound by any agreement that would restrict your work here?'],
    ['government_employee', 'Are you a current or former government employee?'],
  ])('%s: "%s" uses my saved answer, and is asked when unset', (key, label) => {
    expect(at(ca(key, true), label)).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(at(ca(key, false), label)).toMatchObject({ kind: 'fill', value: 'No' });
    expect(at(() => {}, label).kind).toBe('needs_user');
  });
  it('job alerts and marketing: No unless I opt in', () => {
    expect(at(() => {}, 'Would you like to receive updates about future opportunities?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(at(() => {}, 'Do you want to join our talent community?')).toMatchObject({ kind: 'fill', value: 'No' });
  });
});

describe('experience with a skill', () => {
  const at = (label: string) => { const c = ctx(); (c.resume as { skills: Record<string, string[]> }).skills = { Languages: ['Python', 'TypeScript', 'C++'], Frameworks: ['React', 'Node.js'] }; const f = radio(label, ['Yes', 'No']); return resolve(f, match(f), c); };
  it.each(['Do you have experience with React?', 'Do you have experience using Python?', 'Are you proficient in C++?', 'Have you worked with Node.js?'])('"%s" → Yes from my resume skills', (label) => {
    expect(at(label)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it.each(['Do you have experience with Kubernetes?', 'Do you have at least 3 years of experience with Python?', 'Do you have experience with React and Kubernetes?'])('"%s" → asked (not on my resume, or years)', (label) => {
    expect(at(label).kind).toBe('needs_user');
  });
});

describe('skill names written differently', () => {
  const at = (label: string) => { const c = ctx(); (c.resume as { skills: Record<string, string[]> }).skills = { ML: ['Machine Learning', 'Artificial Intelligence', 'YOLOv11', 'GANs', 'RNA-seq data analysis', 'React', 'PyTorch'] }; const f = radio(label, ['Yes', 'No']); return resolve(f, match(f), c); };
  it.each([
    'Do you have experience with ML?',
    'Do you have experience with AI?',
    'Do you have experience with YOLO?',
    'Do you have experience with GAN?',
    'Do you have experience with generative adversarial networks?',
    'Do you have experience with RNA-seq?',
    'Do you have experience with ReactJS?',
    'Do you have experience with machine learning and PyTorch?',
  ])('"%s" → Yes', (label) => expect(at(label)).toMatchObject({ kind: 'fill', value: 'Yes' }));
  it.each(['Do you have experience with Rust?', 'Do you have experience with YOLOv5?'])('"%s" → asked', (label) => expect(at(label).kind).toBe('needs_user'));
});

describe('questions the user asked to be Yes', () => {
  const withSkills = (label: string) => { const c = ctx(); (c.resume as { skills: Record<string, string[]> }).skills = { L: ['Python', 'R', 'SQL'] }; const f = radio(label, ['Yes', 'No']); return resolve(f, match(f), c); };
  it.each([
    'Have you used programming or computational tools (e.g., Python, R, MATLAB) for basic data analysis and visualization?',
    'Have you used tools such as Python or MATLAB?',
    'Do you have experience with any of the following: Python, Julia, Scala?',
  ])('"%s" → Yes when one of the examples is on my resume', (label) => expect(withSkills(label)).toMatchObject({ kind: 'fill', value: 'Yes' }));
  it('no example on my resume: asked', () => expect(withSkills('Have you used tools such as MATLAB or Julia?').kind).toBe('needs_user'));
  it.each([
    'Are you able to commit to full-time working hours (40hrs/week) for the respective duration of this role?',
    'Can you work 40 hrs per week?',
  ])('"%s" → my full-time answer', (label) => {
    const c = ctx(); c.profile.common_answers.full_time_ok = true;
    const f = radio(label, ['Yes', 'No']);
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('phone device type: Mobile in the site’s words', () => {
  it.each([
    [['Personal Mobile', 'Business Landline', 'Home Landline'], 'Personal Mobile'],
    [['Mobile - Personal', 'Landline - Home', 'Work'], 'Mobile - Personal'],
    [['Mobile (Personal)', 'Home Phone', 'Office'], 'Mobile (Personal)'],
    [['Home', 'Work Mobile', 'Personal Mobile'], 'Personal Mobile'],
    [['Smartphone', 'Landline'], 'Smartphone'],
    [['Home Cellular', 'Landline', 'Work'], 'Home Cellular'],
  ])('%j → %s', (options, want) => {
    expect(run(select('Phone Device Type', options))).toMatchObject({ kind: 'fill', value: want });
  });
});

describe('how did you hear, and its Source follow-up', () => {
  it.each([
    ['How did you hear about us?', ['Corporate Websites', 'Job Boards', 'Social Media'], 'Corporate Websites'],
    ['Source', ['Company Website', 'LinkedIn', 'Indeed'], 'Company Website'],
    ['Source', ['Genentech Careers Site', 'Indeed', 'Glassdoor'], 'Genentech Careers Site'],
    ['Source*', ['corporatewebsites', 'Indeed'], 'corporatewebsites'],
    ['Referral source', ['Careers Page', 'Employee Referral', 'Other'], 'Careers Page'],
  ])('"%s" %j → %s', (label, options, want) => {
    expect(run(select(label, options))).toMatchObject({ kind: 'fill', value: want });
  });
  it('a list seen only while filling (Workday): filled, with the order chosen on the page', () => {
    expect(run(field('Source', { type: 'combobox' }))).toMatchObject({ kind: 'fill' });
  });
});

describe('pick-your-skills lists', () => {
  const at = (label: string, options: string[], type: FieldDescriptor['type'] = 'checkbox') => {
    const c = ctx(); (c.resume as { skills: Record<string, string[]> }).skills = { L: ['Python', 'C++', 'Java', 'PyTorch', 'Machine Learning', 'React'] };
    const f = field(label, { type, options }); return resolve(f, match(f), c);
  };
  it('ticks exactly the ones on my resume', () => {
    expect(at('Select skills that align with your background:', ['C', 'C++', 'Python', 'Go', 'ML', 'ReactJS', 'Rust'])).toMatchObject({ kind: 'fill', value: ['C++', 'Python', 'ML', 'ReactJS'] });
    expect(at('Which of the following programming languages are you proficient in?', ['Java', 'Kotlin', 'Swift'], 'multiselect')).toMatchObject({ kind: 'fill', value: ['Java'] });
  });
  it('none on my resume: asked', () => {
    expect(at('Select the tools you have used', ['Excel', 'Tableau']).kind).toBe('needs_user');
  });
});

describe('my standing choices about optional questions', () => {
  it('full time: Yes even when optional', () => {
    const c = ctx(); c.profile.common_answers.full_time_ok = true;
    const f = radio('Are you able to commit to full-time working hours (40hrs/week) for the respective duration of this role?', ['Yes', 'No']);
    f.required = 'no';
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('highest education level: only when required', () => {
    const f = select('What is the highest education level you have obtained?', ['High School Diploma / GED', "Bachelor's Degree"]);
    expect(run({ ...f, required: 'no' }).kind).toBe('skip');
    expect(run({ ...f, required: 'unknown' }).kind).toBe('skip');
    expect(run({ ...f, required: 'yes' })).toMatchObject({ kind: 'fill', value: 'High School Diploma / GED' });
  });
});

describe('country of residence and phone type wordings', () => {
  it.each(['Country of Residence', 'Current country of residence', 'What is your country of residence?', 'Country/Region of Residence'])('%s is the country', (l) => {
    expect(match(select(l, ['A']))?.field).toBe('country');
  });
  it('"legally authorized to work in your country of residence" is not the country', () => {
    expect(match(radio('Are you legally authorized to work in your country of residence?', ['Yes', 'No']))?.field).not.toBe('country');
  });
  it.each([[['United States (US)', 'Canada (CA)'], 'United States (US)'], [['U.S.', 'Other'], 'U.S.'], [['USA', 'Mexico'], 'USA']])('picks %j', (opts, want) => {
    expect(matchOption('United States of America', opts)).toBe(want);
  });
  it.each([[['Cellular Phone', 'Home Phone'], 'Cellular Phone'], [['Mobile Number', 'Landline'], 'Mobile Number']])('phone type %j', (opts, want) => {
    expect(matchOption('Mobile', opts)).toBe(want);
  });
});

describe('middle name', () => {
  const withMiddle = () => { const c = ctx(); c.profile.contact.first_name = 'Jordan'; c.profile.contact.middle_name = 'Lee'; c.profile.contact.last_name = 'Rivera'; return c; };
  it.each(['Full Legal Name', 'Legal Name', 'Your full legal name'])('%s includes it', (l) => {
    const f = field(l);
    expect(resolve(f, match(f), withMiddle())).toMatchObject({ kind: 'fill', value: 'Jordan Lee Rivera' });
  });
  it('a plain Full name is first and last', () => {
    const f = field('Full name');
    expect(resolve(f, match(f), withMiddle())).toMatchObject({ kind: 'fill', value: 'Jordan Rivera' });
  });
  it('a Middle Name box gets it', () => {
    const f = field('Middle Name');
    expect(resolve(f, match(f), withMiddle())).toMatchObject({ kind: 'fill', value: 'Lee' });
  });
});

describe('employment dates in more wordings', () => {
  const withJob = () => { const c = ctx(); (c.resume as { experience: unknown[] }).experience = [{ company: 'Northwind', title: 'Intern', location: '', start: '2025-06', end: '2025-08', current: false, bullets: [] }]; return c; };
  const inExp = (label: string, extra: Partial<FieldDescriptor> = {}) => field(label, { section: 'Work Experience', repeatIndex: 0, ...extra });
  it.each(['Start date (MM/YYYY)', 'Employment start date', 'Date started', 'Start', 'From date', 'From (MM/YYYY)', 'Month started', 'Start date of employment', 'Employment dates from'])('%s is the start', (l) => {
    expect(match(inExp(l))?.field).toBe('exp_start');
  });
  it.each(['End date (MM/YYYY)', 'Date left', 'Date ended', 'End', 'To date', 'Year ended', 'End date (or expected)'])('%s is the end', (l) => {
    expect(match(inExp(l))?.field).toBe('exp_end');
  });
  it.each(['I am currently working in this role', 'Currently employed here', 'Still working here?', 'This is my current job'])('%s is current', (l) => {
    expect(match(inExp(l, { type: 'checkbox' }))?.field).toBe('exp_current');
  });
  it('a current job: "I currently work here" is ticked even when optional, and its end date is left empty, not asked', () => {
    const c = withJob(); Object.assign((c.resume.experience as { current: boolean; end: string | null }[])[0]!, { current: true, end: null });
    const cur = inExp('I currently work here', { type: 'checkbox', required: 'no' });
    expect(resolve(cur, match(cur), c)).toMatchObject({ kind: 'fill', value: 'checked' });
    const end = inExp('To', { type: 'date', required: 'yes' });
    expect(resolve(end, match(end), c)).toMatchObject({ kind: 'skip', reason: 'Current job: no end date' });
  });
  it('a job that started and ended in the same month gets that month in both', () => {
    const c = withJob(); Object.assign(c.resume.experience[0]!, { start: '2025-06', end: '2025-06' });
    for (const l of ['From', 'To']) { const f = inExp(l, { type: 'date', required: 'yes' }); expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: '2025-06-01' }); }
  });
  it('split month and year: "Start date month" picks May from a list, "Start date year" gets 2025; a current job has no end', () => {
    const months = ['Month', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const mo = inExp('Start date month', { type: 'select', options: months, datePart: 'month' });
    expect(match(mo)?.field).toBe('exp_start');
    expect(resolve(mo, match(mo), withJob())).toMatchObject({ kind: 'fill', value: 'June' });
    const yr = inExp('Start date year', { datePart: 'year' });
    expect(resolve(yr, match(yr), withJob())).toMatchObject({ kind: 'fill', value: '2025' });
    const num = inExp('End Month', { type: 'select', options: ['MM', '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'], datePart: 'month' });
    expect(resolve(num, match(num), withJob())).toMatchObject({ kind: 'fill', value: '08' });
    const now = withJob();
    (now.resume.experience[0] as { current: boolean }).current = true;
    const end = inExp('End date year', { datePart: 'year' });
    expect(resolve(end, match(end), now).kind).not.toBe('fill');
  });
  it('outside work experience a bare Start date is not a job date', () => {
    expect(match(field('Start date'))?.field).not.toBe('exp_start');
  });
  it.each([['MM/YYYY', '06/2025'], ['MM/DD/YYYY', '06/01/2025'], ['YYYY-MM', '2025-06']])('a %s box gets %s', (fmt, want) => {
    const f = inExp('Start Date', { dateFormat: fmt });
    expect(resolve(f, match(f), withJob())).toMatchObject({ kind: 'fill', value: want });
  });
});

describe('a job month on a native date box', () => {
  it('gets the 1st', () => {
    const c = ctx(); (c.resume as { experience: unknown[] }).experience = [{ company: 'Northwind', title: 'Intern', location: '', start: '2025-06', end: '2025-08', current: false, bullets: [] }];
    const f = field('Start Date', { type: 'date', section: 'Work Experience', repeatIndex: 0 });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: '2025-06-01' });
  });
});

describe('phone number without the country code', () => {
  const withPhone = () => { const c = ctx(); c.profile.contact.phone = '+1 555-010-0199'; return c; };
  it('a plain phone box gets the number without +1', () => {
    const f = field('Phone number');
    expect(resolve(f, match(f), withPhone())).toMatchObject({ kind: 'fill', value: '555-010-0199' });
  });
  it('a phone group with its own code list still gets the whole number (the code is picked there)', () => {
    const f = field('Phone', { type: 'phone' });
    expect(resolve(f, match(f), withPhone())).toMatchObject({ kind: 'fill', value: '+1 555-010-0199' });
  });
});

describe('country of citizenship: my saved answer only', () => {
  const as = (v: string, visa = '') => { const c = ctx(); c.profile.citizenship = v; c.profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: visa, on_opt: false, stem_opt_eligible: false }]; return c; };
  const countries = ['Canada', 'India', 'United States of America', 'Mexico'];
  it.each(['Country of citizenship', 'Country of Citizenship*', 'Citizenship', 'What is your country of citizenship?', 'Nationality', 'Which country are you a citizen of?', 'Countries of citizenship'])('%s → United States of America', (label) => {
    const f = select(label, countries);
    expect(match(f)?.field).toBe('citizenship');
    expect(resolve(f, match(f), as('United States'))).toMatchObject({ kind: 'fill', value: 'United States of America' });
  });
  it('a visa status that says citizen counts', () => {
    const f = select('Country of citizenship', countries);
    expect(resolve(f, match(f), as('', 'US Citizen'))).toMatchObject({ kind: 'fill', value: 'United States of America' });
  });
  it('nothing saved: never guessed from my address', () => {
    const f = select('Country of citizenship', countries);
    expect(resolve(f, match(f), as('')).kind).not.toBe('fill');
  });
  it('"Citizenship status" is still the visa status question', () => {
    expect(match(select('Citizenship status', ['US Citizen', 'Permanent Resident']))?.field).toBe('visa_status');
  });
});

describe('gender and other demographic lists: decline only when required, blank otherwise', () => {
  const g = (required: 'yes' | 'no' | 'unknown', extra: Partial<FieldDescriptor> = {}) => field('Gender', { type: 'select', options: ['Male', 'Female', 'Non-binary', 'I prefer not to say'], required, ...extra });
  it('required: prefer not to say', () => {
    expect(run(g('yes'))).toMatchObject({ kind: 'fill', value: 'I prefer not to say' });
  });
  it.each(['no', 'unknown'] as const)('%s: left blank', (r) => {
    expect(run(g(r)).kind).toBe('skip');
  });
  it('required list whose options load when opened: declined there', () => {
    expect(run(field('Gender', { type: 'combobox', required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'decline' });
    expect(run(field('Race / Ethnicity', { type: 'typeahead', required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'decline' });
  });
  it('two decline options: the first, not left to me', () => {
    expect(run(g('yes', { options: ['Male', 'Female', 'Decline to self-identify', 'I do not wish to answer'] }))).toMatchObject({ kind: 'fill', value: 'Decline to self-identify' });
  });
});

describe('confirm-email boxes in their usual wordings', () => {
  it.each(['Confirm email', 'Confirm your email address', 'Re-enter email', 'Retype your email', 'Verify email address', 'Email confirmation', 'Email (confirm)', 'Repeat email address', 'Please confirm your email address'])('%s: my email', (label) => {
    expect(match({ label })?.field).toBe('email');
  });
  it('not a code sent to my email', () => {
    expect(match({ label: 'Confirm your email with the code we sent' })?.field).not.toBe('email');
  });
});

describe('required acknowledgments (rule 5, second exception)', () => {
  const ack = (label: string, options: string[] | undefined, required: 'yes' | 'no', type: FieldDescriptor['type'] = 'radio') => run(field(label, { type, required, ...(options ? { options } : {}) }));
  it('required, only answer accepts it: ticked, flagged for me', () => {
    expect(ack('Arbitration Acknowledgment:', ['I Acknowledge/Accept this Statement'], 'yes')).toMatchObject({ kind: 'fill', value: 'I Acknowledge/Accept this Statement', review: true });
    expect(ack('GDPR Acknowledgement', ['I Acknowledge/Accept this Statement'], 'yes')).toMatchObject({ kind: 'fill' });
    expect(ack('I acknowledge that I have read the privacy notice', undefined, 'yes', 'checkbox')).toMatchObject({ kind: 'fill', value: 'checked' });
  });
  it('optional: left to me', () => {
    expect(ack('Arbitration Acknowledgment:', ['I Acknowledge/Accept this Statement'], 'no').kind).not.toBe('fill');
  });
  it('"true and complete" certification and at-will statement (widened at my request): ticked', () => {
    expect(ack('I certify that the information I have provided is true and complete to the best of my knowledge.', undefined, 'yes', 'checkbox')).toMatchObject({ kind: 'fill', value: 'checked', review: true });
    expect(ack('I understand that if an employment relationship is established I have the right to terminate my employment at any time and for any reason; Acme retains the same right.', undefined, 'yes', 'checkbox')).toMatchObject({ kind: 'fill', value: 'checked' });
  });
  it('signatures and opt-ins: left to me', () => {
    expect(ack('I acknowledge this is my electronic signature', undefined, 'yes', 'checkbox').kind).not.toBe('fill');
    expect(ack('Check Yes or No to indicate your agreement to receive text message updates', ['Yes - I consent to receiving text messages', 'No - I do not consent'], 'yes').kind).not.toBe('fill');
  });
});

describe('Location search boxes', () => {
  it('the city with its state both ways, then the state, then the country, when the list loads as I type', () => {
    const c = ctx();
    Object.assign(c.profile.contact.address, { city: 'Seattle', state: 'WA', country: 'United States' });
    const f = field('Location', { type: 'typeahead', required: 'yes' });
    const d = resolve(f, match(f), c);
    expect(d.kind).toBe('fill');
    expect(d).toMatchObject({ value: 'Seattle, WA', alternatives: ['Seattle, Washington', 'Seattle, Washington, United States', 'WA', 'Washington', 'United States'] });
    const city = field('City', { type: 'typeahead', required: 'yes' });
    expect(resolve(city, match(city), c)).toMatchObject({ value: 'Seattle, WA', alternatives: ['Seattle, Washington', 'Seattle, Washington, United States'] });
    const text = field('City', { type: 'text', required: 'yes' });
    expect(resolve(text, match(text), c)).toMatchObject({ value: 'Seattle' });
  });
});

describe('degree progress, gender and veteran wording', () => {
  const student = () => { const c = ctx(); (c.resume as { education: unknown[] }).education = [{ school: 'Lakeside University', degree: 'B.S.', majors: ['Computer Science'], start: '2024-08', end: '2028-05', expected: true, gpa: '', activities: [] }]; return c; };
  const yn = (label: string, c = student()) => { const f = radio(label, ['Yes', 'No']); return [match(f)?.field, resolve(f, match(f), c)] as const; };
  it('"currently in the process of earning a full time Bachelor’s degree" is enrolled: Yes', () => {
    const [field, d] = yn('Are you currently in the process of earning a full time Bachelor’s degree at an accredited four-year college or university?');
    expect(field).toBe('currently_enrolled');
    expect(d).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('"completed one year of study in your current Bachelor’s degree" is Yes once I started a year ago, else mine', () => {
    const q = 'Will you have completed one year of study in your current Bachelor\'s degree program prior to the potential internship commencing?';
    expect(yn(q)).toMatchObject(['year_of_study_done', { kind: 'fill', value: 'Yes' }]);
    const c = student(); (c.resume.education[0] as { start: string }).start = new Date().toISOString().slice(0, 7);
    expect(yn(q, c)[1].kind).not.toBe('fill');
  });
  it('required gender: "Do not wish to declare" is the decline', () => {
    const f = radio('Please select your gender.', ['Male', 'Female', 'Do not wish to declare']);
    expect(resolve(f, match(f), ctx())).toMatchObject({ kind: 'fill', value: 'Do not wish to declare' });
  });
  it('required veteran question: prefer not to answer, else "I am not a protected veteran"', () => {
    const q = 'If you believe you belong to any of the classifications of protected veterans listed above, please indicate by checking the appropriate box below.';
    const f = radio(q, ['I identify as one or more of the classifications of protected veteran', 'I am not a protected veteran', 'I prefer not to answer']);
    expect(resolve(f, match(f), ctx())).toMatchObject({ kind: 'fill', value: 'I prefer not to answer' });
    const g = radio(q, ['I identify as one or more of the classifications of protected veteran', 'I am not a protected veteran']);
    expect(resolve(g, match(g), ctx())).toMatchObject({ kind: 'fill', value: 'I am not a protected veteran' });
  });
});

describe('Greenhouse internship questions', () => {
  const student = (degree: string) => { const c = ctx(); (c.resume.education[0] as { degree: string }).degree = degree; return c; };
  const sel = (label: string, options: string[]) => field(label, { type: 'select', options });
  it('"returning to an undergraduate or graduate program": the level of the degree I am in', () => {
    const f = sel('Will you be returning to an undergraduate or graduate program after the internship if selected?', ['Undergraduate', 'Graduate']);
    expect(match(f)?.field).toBe('returning_program_level');
    expect(resolve(f, match(f), student('Bachelor of Science'))).toMatchObject({ kind: 'fill', value: 'Undergraduate' });
    expect(resolve(f, match(f), student('M.S.'))).toMatchObject({ kind: 'fill', value: 'Graduate' });
  });
  it('"Does the deemed export rule affect your employment?": No for a US citizen, else mine', () => {
    const f = sel('Does the deemed export rule affect your employment by Acme?', ['Yes', 'No']);
    const c = ctx(); c.profile.citizenship = 'United States';
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'No' });
    expect(resolve(f, match(f), ctx()).kind).not.toBe('fill');
  });
  it('a required "Acknowledge/Confirm" box under "Personal Information Policy" is ticked for me to check', () => {
    const f = field('Acknowledge/Confirm', { type: 'checkbox', section: 'Personal Information Policy', required: 'yes' });
    expect(resolve(f, match(f), ctx())).toMatchObject({ kind: 'fill', value: 'checked', review: true });
  });
  it('the phone Country list ("United States +1") with a number saved without +1: my country finds it', () => {
    const c = ctx(); Object.assign(c.profile.contact, { phone: '5551234567' }); c.profile.contact.address.country = 'United States';
    const f = field('Country', { type: 'select', options: ['Canada +1', 'United States +1', 'United Kingdom +44'], hint: { field: 'phone_country_code', confidence: 1, source: 'adapter', evidence: '' } });
    expect(resolve(f, match(f, { adapter: f.hint }), c)).toMatchObject({ kind: 'fill', value: 'United States +1' });
  });
});

describe('nights and weekends', () => {
  it('asked until I save an answer, then that answer', () => {
    const f = radio('Are you willing and able to work nights and weekends?', ['Yes', 'No']);
    expect(match(f)?.field).toBe('nights_weekends');
    expect(resolve(f, match(f), ctx()).kind).toBe('needs_user');
    const c = ctx(); c.profile.common_answers.nights_weekends = true;
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
});

describe('the disability form (CC-305)', () => {
  it('my name and today’s date, even when not marked required; Employee ID is never filled', () => {
    const c = ctx(); Object.assign(c.profile.contact, { first_name: 'Jordan', last_name: 'Rivera' }); const sec = 'Voluntary Self-Identification of Disability';
    const name = field('Name', { section: sec, required: 'no' });
    expect(resolve(name, match(name), c)).toMatchObject({ kind: 'fill', value: 'Jordan Rivera' });
    const date = field('Date', { section: sec, type: 'date', required: 'no' });
    expect(resolve(date, match(date), c)).toMatchObject({ kind: 'fill', value: ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date()) });
    const id = field('Employee ID (if applicable)', { section: sec, required: 'yes' });
    expect(resolve(id, match(id), c)).toMatchObject({ kind: 'skip' });
  });
});

describe('Workday Websites blocks', () => {
  it('"URL" in Websites 1, 2, 3: my website, portfolio and GitHub, one each; none left over → nothing', () => {
    const c = ctx(); Object.assign(c.profile.links, { website: 'https://site.example', portfolio: 'https://folio.example', github: 'https://github.com/example' });
    const url = (i: number) => field('URL', { section: 'Websites', repeatIndex: i, required: 'yes' });
    const out = resolveForm([0, 1, 2, 3].map((i) => ({ field: url(i), match: match(url(i)) })), c, new Set());
    expect(out.map((d) => (d.kind === 'fill' ? d.value : d.kind))).toEqual(['https://site.example', 'https://folio.example', 'https://github.com/example', 'needs_user']);
  });
});

describe('terms and conditions (ticked when required, at my request 2026-12-31)', () => {
  it('required: ticked for me to check; optional: untouched; marketing never', () => {
    expect(run(field('By selecting the checkbox, you agree to our Terms and Conditions and Applicant Privacy Policy.', { type: 'checkbox', required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'checked', review: true });
    expect(run(field('Terms and Conditions', { type: 'checkbox', required: 'yes', options: ['Yes, I have read and consent to the terms and conditions'] }))).toMatchObject({ kind: 'fill', value: 'Yes, I have read and consent to the terms and conditions' });
    expect(run(field('Yes, I have read and consent to the terms and conditions', { type: 'checkbox', required: 'yes' }))).toMatchObject({ kind: 'fill', value: 'checked' });
    expect(run(field('I agree to the Terms and Conditions', { type: 'checkbox', required: 'no' })).kind).not.toBe('fill');
    expect(run(field('I agree to receive marketing emails and the terms of use', { type: 'checkbox', required: 'yes' })).kind).not.toBe('fill');
  });
});

describe('student work permits, school, GPA and accommodations', () => {
  const yn = (label: string, mod: (c: ResolveCtx) => void = () => {}) => { const c = ctx(); mod(c); const f = radio(label, ['Yes', 'No']); return [match(f)?.field, resolve(f, match(f), c)] as const; };
  it('"Will you require the support of CPT or OPT?": No when I am authorized with no visa; Yes on F-1', () => {
    const q = 'Will you require the support of CPT or OPT for this role?';
    const citizen = (c: ResolveCtx) => (c.profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: '', on_opt: false, stem_opt_eligible: false }]);
    expect(yn(q, citizen)).toMatchObject(['needs_cpt_opt', { kind: 'fill', value: 'No' }]);
    expect(yn(q, (c) => (citizen(c), (c.profile.eligibility[0]!.visa_status = 'F-1'))) [1]).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(yn(q)[1].kind).not.toBe('fill'); // nothing saved: mine
  });
  it('"Will you be returning to schooling after the contract ends?" is enrolled', () => {
    expect(yn('This is a temporary role for current university students who must return to schooling after the program closes in August 2027. Will you be returning to schooling (including that of an additional degree program) after the contract ends?')[0]).toBe('currently_enrolled');
  });
  it('"GPA at a 3.0 or higher? ... convert to the 4.0 scale": my GPA against 3.0', () => {
    const q = 'Is your predicted / obtained GPA for your current academic program at a 3.0 or higher? If your institution does not use US Grade Point Average (GPA), please convert your grade to the 4.0 scale.';
    expect(yn(q, (c) => (c.profile.education_extras.gpa = '3.7'))).toMatchObject(['gpa_at_least', { kind: 'fill', value: 'Yes' }]);
    expect(yn(q, (c) => (c.profile.education_extras.gpa = '2.8'))[1]).toMatchObject({ kind: 'fill', value: 'No' });
  });
  it('"reasonable adjustments ... because of a medical condition": my saved answer, No', () => {
    expect(yn('We are committed to a fair process. If you need any reasonable adjustments to be made to help mitigate any particular challenges you face because of a medical condition, please let us know below, by clicking on ‘Yes’')).toMatchObject(['needs_accommodation', { kind: 'fill', value: 'No' }]);
  });
  it('required ethnicity and gender: "Not Specified" and "Not Declared" are the declines', () => {
    const e = radio('Please select the ethnicity which most accurately describes how you identify yourself.', ['Hispanic or Latino', 'White', 'Not Specified (United States of America)']);
    expect(resolve(e, match(e), ctx())).toMatchObject({ kind: 'fill', value: 'Not Specified (United States of America)' });
    const g = radio('Please select your gender.', ['Male', 'Female', 'Not Declared']);
    expect(resolve(g, match(g), ctx())).toMatchObject({ kind: 'fill', value: 'Not Declared' });
  });
});

describe('yes-questions about the job itself', () => {
  const yesCtx = () => { const c = ctx(); c.profile.availability.work_modes = ['onsite']; c.profile.eligibility = [{ country: 'United States', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false, visa_status: 'Citizen' }] as never; return c; };
  const ask = (label: string, c = yesCtx()) => { const f = field(label, { type: 'radio', options: ['Yes', 'No'], required: 'no' }); return resolve(f, match(f), c); };
  it('on site for the internship: Yes, even when optional', () => {
    expect(ask('Are you able to work onsite at Acme’s Springfield headquarters for the duration of the internship? (12 weeks)')).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('full-time internship: Yes; a university thesis or report: No', () => {
    expect(ask('Are you available for a full-time internship? Only full-time positions are offered.', ctx())).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(ask('Do you need to write a thesis or report for your university as part of your internship?', ctx())).toMatchObject({ kind: 'fill', value: 'No' });
  });
  it('school location and a full graduation date', () => {
    const c = ctx();
    c.profile.education_extras.school_location = 'Springfield, IL';
    c.profile.education_extras.graduation_date = '2028-06-15';
    const at = (f: FieldDescriptor) => resolve(f, match(f), c);
    expect(at(field('Current School Location (Please spell out the city and abbreviate the state. Example: Ann Arbor, MI)'))).toMatchObject({ kind: 'fill', value: 'Springfield, IL' });
    expect(at(field('Please input your anticipated graduation date', { dateFormat: 'MM/DD/YYYY' }))).toMatchObject({ kind: 'fill', value: '06/15/2028' });
  });
  it('my standing answers to screening questions', () => {
    const q = (label: string, options = ['Yes', 'No']) => { const f = radio(label, options); return resolve(f, match(f), { ...ctx(), company: 'Acme' }); };
    expect(q('SMS Text Message Consent')).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(q('Do you consent to receiving text messages throughout your application process including interview details and reminders?')).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(q('Would you like to receive marketing text messages about new jobs?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(q('Are you a current employee or working for Acme in some other capacity?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(q('Are you a former/current intern or contractor?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(q('Are you or any member of your family a recipient of funding from Acme or do you have any prior business or regulatory relationship with Acme?')).toMatchObject({ kind: 'fill', value: 'No' });
    expect(q('I authorize Acme to consider me for other job opportunities for the next 36 months')).toMatchObject({ kind: 'fill', value: 'Yes' });
    expect(q('Choose One', ['I identify as one or more of the classifications of protected veteran listed above.', 'I am not a protected veteran', 'Decline self-identification'])).toMatchObject({ kind: 'fill', value: 'Decline self-identification' });
  });
  it('not set in my profile: left to me, never guessed', () => {
    expect(ask('Are you able to work onsite at our HQ for the duration of the internship?', ctx()).kind).not.toBe('fill');
  });
  it('"authorized to work with any employers in the US now": my saved Yes', () => {
    const f = field('Are you authorized to work with any employers in the US now?', { type: 'radio', options: ['Yes', 'No'], required: 'yes' });
    expect(resolve(f, match(f), yesCtx())).toMatchObject({ kind: 'fill', value: 'Yes' });
  });
  it('current company: only when required', () => {
    const c = ctx(); (c.resume as { experience: unknown[] }).experience = [{ company: 'Acme', title: 'Intern', start: '2026-06', end: '', current: true, location: '', bullets: [] }];
    expect(resolve(field('Current company', { required: 'no' }), match(field('Current company')), c).kind).toBe('skip');
    expect(resolve(field('Current company', { required: 'yes' }), match(field('Current company')), c)).toMatchObject({ kind: 'fill', value: 'Acme' });
  });
  it('"Current location" from a list: the option for my city', () => {
    const c = ctx(); Object.assign(c.profile.contact.address, { city: 'Cupertino', state: 'CA', country: 'United States' });
    const f = field('Current location', { type: 'select', required: 'yes', options: ['San Jose, California, United States', 'Cupertino, California, United States', 'Remote'] });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'Cupertino, California, United States' });
    const g = field('Current location', { type: 'select', required: 'yes', options: ['California', 'New York', 'Texas'] });
    expect(resolve(g, match(g), c)).toMatchObject({ kind: 'fill', value: 'California' });
  });
});

describe('state, pronouns, preferred name', () => {
  it('"Which U.S. State or Canadian Province do you reside in?" is my state, from a list', () => {
    const c = ctx(); Object.assign(c.profile.contact.address, { city: 'Cupertino', state: 'CA', country: 'United States' });
    const f = field('Which U.S. State or Canadian Province do you reside in?', { type: 'select', required: 'yes', options: ['Alberta', 'California', 'Colorado'] });
    expect(match(f)?.field).toBe('state');
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'California' });
  });
  it('a State box that searches as I type: my abbreviation, then the full name', () => {
    const c = ctx(); Object.assign(c.profile.contact.address, { city: 'Cupertino', state: 'CA', country: 'United States' });
    const f = field('State', { type: 'typeahead', required: 'yes' });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'CA', alternatives: expect.arrayContaining(['California']) });
  });
  it('an address lookup gets my street with my city, so another town’s same street is never picked', () => {
    const c = ctx(); Object.assign(c.profile.contact.address, { street: '1 Main St', city: 'Springfield' });
    const f = field('Address Line 1', { type: 'typeahead', required: 'yes' });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: '1 Main St, Springfield' });
    const g = field('Address Line 1', { type: 'text', required: 'yes' });
    expect(resolve(g, match(g), c)).toMatchObject({ kind: 'fill', value: '1 Main St' });
  });
  it('a references upload gets my saved references file; a references text box never gets a file name', () => {
    const c = { ...ctx(), referencesFile: 'references.pdf' };
    const f = field('Please upload a file containing 2–3 professional references:', { type: 'file', required: 'yes' });
    expect(match(f)?.field).toBe('references_file');
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: 'references.pdf' });
    const t = field('References (PDF)', { type: 'text', required: 'yes' });
    expect(resolve(t, match(t), c).kind).not.toBe('fill');
  });
  it('pronouns: required → my saved ones in the list’s spelling; optional → untouched', () => {
    const c = ctx(); c.profile.contact.pronouns = 'he/him';
    for (const opts of [['She/Her', 'He/Him', 'They/Them'], ['she/her/hers', 'he/him/his', 'Prefer not to say'], ['He / Him / His', 'Other']]) {
      const f = field('Pronouns', { type: 'select', required: 'yes', options: opts });
      expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: opts.find((o) => /^he/i.test(o)) });
    }
    const g = field('Pronouns', { type: 'select', required: 'no', options: ['She/Her', 'He/Him'] });
    expect(resolve(g, match(g), c).kind).toBe('skip');
  });
  it('preferred name: required and none saved → my first name; optional → blank', () => {
    const c = ctx(); c.profile.contact.preferred_name = ''; c.profile.contact.first_name = 'Jordan';
    const f = field('Preferred name', { required: 'yes' });
    expect(resolve(f, match(f), c)).toMatchObject({ kind: 'fill', value: c.profile.contact.first_name });
    expect(resolve(field('Preferred name', { required: 'no' }), match(f), c).kind).not.toBe('fill');
  });
});
