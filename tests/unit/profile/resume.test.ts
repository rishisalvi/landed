// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import mammoth from 'mammoth';
import { describe, expect, it } from 'vitest';
import { docxHtmlToLines, extractPdf, type PdfJs } from '@/profile/resume/lines';
import { parseResume } from '@/profile/resume/parse';

const file = (n: string) => readFileSync(`fixtures/resumes/${n}`);
const ab = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

// Every job, date and bullet, verbatim. Same person in all three layouts.
const expected = {
  experience: [
    { company: 'Northwind Analytics', title: 'Software Engineer', location: 'Seattle, WA', start: '2023-06', end: null, current: true, bullets: [
      'Built a streaming ingestion service in Go that processes 2M events per day, cutting dashboard latency from 15 minutes to 40 seconds.',
      'Led migration of 14 cron jobs to Airflow; on-call pages fell by half.',
      'Mentored two interns on code review and testing practices.' ] },
    { company: 'Blue Heron Labs', title: 'Software Engineering Intern', location: 'Portland, OR', start: '2022-05', end: '2022-08', current: false, bullets: [
      'Added end-to-end tests with Playwright, raising coverage of the checkout flow to 85%.',
      'Shipped a self-serve CSV export used by 300+ customers in its first month.' ] },
    { company: 'Lakeside University IT', title: 'Student Developer', location: 'Remote', start: '2020-09', end: '2022-04', current: false, bullets: [
      'Maintained a Django course-registration tool serving 9,000 students across three campuses.' ] },
  ],
  education: [
    { school: 'Lakeside University', degree: 'B.S.', majors: ['Computer Science'], start: '2019-09', end: '2023-05', expected: false, gpa: '3.7',
      activities: ['Teaching assistant, Data Structures (CS 201)'] },
  ],
  projects: [
    { name: 'TrailMap', context: '', start: '2024-01', end: '2024-03', bullets: [
      'Offline-first hiking map PWA built with React and IndexedDB, with tile caching for areas without signal.' ] },
  ],
  publications: [],
  awards: ["Dean's List, 2021 and 2022"],
  skills: { Languages: ['Go', 'Python', 'TypeScript', 'SQL'], Tools: ['Airflow', 'PostgreSQL', 'Docker', 'Playwright'] },
};

const load = async (name: string) =>
  name.endsWith('.pdf')
    ? extractPdf(ab(file(name)), pdfjs as unknown as PdfJs)
    : // Node build of mammoth takes `buffer`; the extension uses the browser build with `arrayBuffer`.
      docxHtmlToLines((await mammoth.convertToHtml({ buffer: file(name) })).value);

describe.each(['a-single-column.pdf', 'b-two-column.pdf', 'c-docx.docx'])('resume layout %s', (name) => {
  it('parses every job, date and bullet exactly', async () => {
    const { resume } = parseResume(await load(name));
    expect(resume).toEqual(expected);
  });

  it('keeps contact lines out of the resume data', async () => {
    const { resume, unparsed } = parseResume(await load(name));
    expect(JSON.stringify(resume)).not.toContain('jordan.rivera@example.com');
    expect(unparsed.map((u) => u.text).join('\n')).toContain('jordan.rivera@example.com');
  });
});

describe('parser edge cases', () => {
  const L = (text: string, bullet = false) => ({ text, bullet });

  it('flags an entry it cannot split instead of guessing', () => {
    const { resume } = parseResume([L('Experience'), L('Acme Engineering Lead Engineer\tJan 2020 – Present'), L('Did things', true)]);
    expect(resume.experience[0]).toMatchObject({ needs_review: true, start: '2020-01', current: true, bullets: ['Did things'] });
  });

  it('flags a company with a location glued on', () => {
    const { resume } = parseResume([L('Experience'), L('Blue Heron Labs Portland, OR'), L('Software Engineer'), L('May 2022 – Aug 2022')]);
    expect(resume.experience[0]?.needs_review).toBe(true);
  });

  it('treats a bold run in DOCX as a field boundary', () => {
    expect(docxHtmlToLines('<p><strong>Blue Heron Labs</strong> Portland, OR</p>')).toEqual([
      { text: 'Blue Heron Labs\t Portland, OR', bullet: false },
    ]);
  });

  it('reads expected graduation dates', () => {
    const { resume } = parseResume([L('Education'), L('Lakeside University\tExpected May 2026'), L('B.A. in History')]);
    expect(resume.education[0]).toMatchObject({ school: 'Lakeside University', end: '2026-05', expected: true, start: '' });
  });

  it('sends unknown sections to unparsed, never drops them', () => {
    const { unparsed } = parseResume([L('Certifications'), L('AWS Certified Developer')]);
    expect(unparsed).toEqual([{ section: 'Certifications', text: 'AWS Certified Developer' }]);
  });
});
