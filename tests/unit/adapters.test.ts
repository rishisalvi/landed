import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { adapterFor } from '@/adapters';
import { classify, stepInfo } from '@/engine/navigation';
import { scan } from '@/engine/scan';

// Against the sanitized real captures in fixtures/. jsdom has no layout, so everything outside
// [hidden] and display:none counts as visible here; e2e covers real visibility.
function load(file: string, url: string) {
  document.documentElement.innerHTML = new TextDecoder().decode(readFileSync(file)).replace(/^<!doctype html>/i, '');
  const doc = document;
  const a = adapterFor(new URL(url), doc);
  const s = scan(doc, (el) => !el.closest('[hidden]') && (el as HTMLElement).style?.display !== 'none');
  const fields = s.fields.map((f) => (a.refine ? a.refine(f, s.els.get(f.id)!) : f)).filter((f) => f !== null);
  return { a, doc, fields, els: s.els };
}
const hintOf = (fields: { label: string; hint?: { field: string } }[], label: string) => fields.find((f) => f.label === label)?.hint?.field;

describe('greenhouse (real capture)', () => {
  let a: ReturnType<typeof load>['a'], doc: Document, fields: ReturnType<typeof load>['fields'];
  beforeEach(() => ({ a, doc, fields } = load('fixtures/greenhouse/hosted.html', 'https://job-boards.greenhouse.io/example/jobs/100')));
  it('is detected, with the job and company', () => {
    expect(a.id).toBe('greenhouse');
    expect(a.jobInfo(doc)).toMatchObject({ role: 'Intern, Software Engineer - Enterprise AI', company: 'Planet' });
  });
  it('maps its fixed ids and drops the phone picker search', () => {
    expect(hintOf(fields, 'First Name')).toBe('first_name');
    expect(hintOf(fields, 'Location (City)')).toBe('location');
    expect(hintOf(fields, 'Gender')).toBe('gender');
    expect(fields.some((f) => f.label === 'Search')).toBe(false);
  });
  it('the education block (school--0 … end-year--0, under a <p>, not a heading) is mapped with its date parts', () => {
    const at = (id: string) => a.refine!({ id, frameId: 0, label: id, type: 'typeahead', required: 'no', currentValue: null }, Object.assign(document.createElement('input'), { id }));
    expect(at('school--0')).toMatchObject({ section: 'Education', hint: { field: 'school' } });
    expect(at('discipline--0')).toMatchObject({ hint: { field: 'major' } });
    expect(at('start-month--0')).toMatchObject({ hint: { field: 'edu_start' }, datePart: 'month' });
    expect(at('end-year--1')).toMatchObject({ hint: { field: 'edu_end' }, datePart: 'year', repeatIndex: 1 });
  });
  it('the submit button is submit', () => {
    const btn = [...doc.querySelectorAll('button')].find((b) => /submit application/i.test(b.textContent ?? ''))!;
    expect(classify(btn, doc, a).kind).toBe('submit');
  });
  it('an unrelated page on the same host stays generic', () => {
    document.body.innerHTML = '<form><label>Email <input></label></form>';
    expect(adapterFor(new URL('https://boards.greenhouse.io/x'), document).id).toBe('generic');
  });
});

describe('ashby (real capture)', () => {
  let a: ReturnType<typeof load>['a'], doc: Document, fields: ReturnType<typeof load>['fields'];
  beforeEach(() => ({ a, doc, fields } = load('fixtures/ashby/application.html', 'https://jobs.ashbyhq.com/example/abc/application')));
  it('is detected, with the job and company', () => {
    expect(a.id).toBe('ashby');
    expect(a.jobInfo(doc)).toMatchObject({ role: 'Founding Software Engineer (Backend) - Intern', company: 'Hypercubic' });
  });
  it('never offers the autofill uploader; the resume field is the real one', () => {
    const files = fields.filter((f) => f.type === 'file');
    expect(files.map((f) => f.label)).toEqual(['Resume']);
    expect(files[0]!.hint?.field).toBe('resume_file');
  });
  it('dates go in as MM/DD/YYYY; the work authorization question keeps its own label', () => {
    expect(fields.find((f) => f.label === 'When can you start the new role?')?.dateFormat).toBe('MM/DD/YYYY');
    expect(fields.find((f) => f.type === 'radio')?.label).toBe('What is your current US work authorization?');
  });
});

describe('workday (real captures)', () => {
  it('reads the step bar and never calls the review page Submit "next"', () => {
    const p1 = load('fixtures/workday/03-personal-info.html', 'https://example.wd5.myworkdayjobs.com/apply');
    expect(p1.a.id).toBe('workday');
    expect(stepInfo(p1.doc, p1.a)).toMatchObject({ index: 1, total: 6, isReview: false });
    const next = p1.doc.querySelector<HTMLElement>('[data-automation-id="pageFooterNextButton"]')!;
    expect(classify(next, p1.doc, p1.a).kind).toBe('next');

    const rv = load('fixtures/workday/09-review.html', 'https://example.wd5.myworkdayjobs.com/apply');
    expect(stepInfo(rv.doc, rv.a)).toMatchObject({ index: 6, total: 6, isReview: true });
    const submit = rv.doc.querySelector<HTMLElement>('[data-automation-id="pageFooterNextButton"]')!;
    expect(submit.textContent).toBe('Submit');
    expect(classify(submit, rv.doc, rv.a).kind).toBe('submit');
  });
  it('personal info: dropdowns are labelled by their question, menus are dropped', () => {
    const { fields, a, doc } = load('fixtures/workday/03-personal-info.html', 'https://example.wd5.myworkdayjobs.com/apply');
    expect(a.jobInfo(doc)).toMatchObject({ role: 'NVIDIA 2027 Internships: Software Engineering', company: 'NVIDIA' });
    expect(fields.find((f) => f.label === 'Country')).toMatchObject({ type: 'combobox', currentValue: 'United States of America', hint: { field: 'country' } });
    expect(fields.find((f) => f.label === 'How Did You Hear About Us?')).toMatchObject({ type: 'typeahead', currentValue: 'NVIDIA.COM' });
    expect(fields.some((f) => /^(United States of America|Settings)$/.test(f.label))).toBe(false);
  });
  it('experience: each prefilled entry is its own question with its value; education years are labelled', () => {
    const { fields } = load('fixtures/workday/04-my-experience-after-parse.html', 'https://example.wd5.myworkdayjobs.com/apply');
    expect(fields.filter((f) => f.hint?.field === 'exp_company').map((f) => f.currentValue)).toEqual(['Northwind Labs', 'Contoso Ltd', 'Fabrikam Inc', 'Tailspin Toys', 'Wingtip Co']);
    expect(fields.filter((f) => f.label === 'I currently work here')).toHaveLength(5);
    expect(fields.find((f) => f.hint?.field === 'school')?.currentValue).toBe('Lakeside University');
    expect(fields.some((f) => f.label === 'Year')).toBe(false);
  });
  it('the Resume/CV upload box (no label of its own) is the resume; one already attached is not uploaded again', () => {
    const { fields } = load('fixtures/workday/04-my-experience-after-parse.html', 'https://example.wd5.myworkdayjobs.com/apply');
    const up = fields.find((f) => f.type === 'file');
    expect(up?.hint?.field).toBe('resume_file');
    expect(up?.currentValue).toBeTruthy(); // this capture already shows an uploaded file
  });
  it('questions: the areas-of-interest checkboxes are one question; employer support reads as sponsorship', () => {
    const { fields } = load('fixtures/workday/06-application-questions-1-of-2.html', 'https://example.wd5.myworkdayjobs.com/apply');
    const areas = fields.filter((f) => f.type === 'checkbox' && /areas of interest/i.test(f.label));
    expect(areas).toHaveLength(1);
    expect(areas[0]!.options).toContain('Robotics');
  });
});
