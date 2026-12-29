import { describe, expect, it } from 'vitest';
import type { FieldDescriptor } from '@/engine/types';
import { emptyProfile } from '@/profile/schema';
import { match } from '@/rules/match';
import { resolve, type ResolveCtx } from '@/rules/resolve';

const field = (label: string, extra: Partial<FieldDescriptor> = {}): FieldDescriptor => ({ id: label, frameId: 0, label, type: 'text', required: 'yes', currentValue: null, ...extra });
const ctx = (): ResolveCtx => {
  const profile = emptyProfile();
  const resume = {
    education: [{ school: 'University of California, Berkeley', degree: 'Bachelor of Science', majors: ['Electrical Engineering & Computer Sciences', 'Bioengineering'], minors: [], start: '2024-08', end: '2028-05', expected: true, gpa: '', activities: [], location: '' }],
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
    expect(run(field('Major'))).toMatchObject({ kind: 'fill', value: 'Electrical Engineering & Computer Sciences; Bioengineering' });
  });
  it('a list: EECS in whatever wording the list uses', () => {
    expect(run(select('Field of study', ['Computer Science', 'Electrical Engineering & Computer Science', 'Bioengineering']))).toMatchObject({ kind: 'fill', value: 'Electrical Engineering & Computer Science' });
    expect(run(select('Major', ['Computer Science', 'Electrical Engineering and Computer Sciences']))).toMatchObject({ kind: 'fill', value: 'Electrical Engineering and Computer Sciences' });
  });
  it('a list without EECS: Computer Science', () => {
    expect(run(select('Major', ['Bioengineering', 'Computer Science', 'Electrical Engineering']))).toMatchObject({ kind: 'fill', value: 'Computer Science' });
  });
  it('a list we only see after searching (Workday): EECS first, Computer Science as the fallback', () => {
    expect(run(field('Field of Study', { type: 'typeahead' }))).toMatchObject({ kind: 'fill', value: 'Electrical Engineering & Computer Sciences', alternatives: ['Computer Science'] });
  });
});
