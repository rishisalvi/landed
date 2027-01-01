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

  it('"Jun – Aug 2025" shares the year; one month alone starts and ends that month', () => {
    const { resume } = parseResume([L('Experience'), L('Software Engineering Intern\tAcme\tJun – Aug 2025'), L('Did things', true), L('Research Assistant\tLakeside Lab\tMar 2024'), L('Helped', true)]);
    expect(resume.experience[0]).toMatchObject({ start: '2025-06', end: '2025-08', current: false });
    expect(resume.experience[1]).toMatchObject({ start: '2024-03', end: '2024-03', current: false });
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

// LaTeX-style layout: hanging-indent citations and awards, wrapped project titles, "B.S., X; Y" degrees, single dates.
describe('resume layout d-latex-style.pdf', () => {
  it('parses wrapped and hanging-indent entries exactly', async () => {
    const { resume } = parseResume(await load('d-latex-style.pdf'));
    expect(resume).toEqual({
      education: [
        { school: 'Lakeside University', degree: 'B.S.', majors: ['Computer Science', 'Statistics'], start: '', end: '2028-05', expected: true, gpa: '3.9',
          activities: ['Activities: Robotics Club (Treasurer)'] },
      ],
      experience: [
        { company: 'Harbor Analytics Club (Client: Tidewater Co.)', title: 'Student Consultant', location: '', start: '2025-09', end: null, current: true,
          bullets: ['Modeled 40K+ shipping records to find a routing delay costing 12% of on-time deliveries.'] },
        { company: 'Marsh Lab, Lakeside University', title: 'Research Assistant', location: '', start: '2024-06', end: '2024-06', current: false, needs_review: true,
          bullets: ['Labeled 1,200 drone images of salt marsh vegetation for a segmentation baseline.'] },
      ],
      publications: [
        { citation: 'Rivera, J. (2024). A Lightweight Convolutional Model for Counting Shorebirds in Drone Imagery Collected Along Tidal Flats. 2024 Regional Conference on Applied Machine Learning (RCAML), 101–108.', url: '' },
        { citation: 'Rivera, J. (2023). Estimating Marsh Elevation Change From Repeat Photogrammetry and Field Survey Data. 2023 Coastal Data Science Symposium, 12–19.', url: '' },
      ],
      projects: [
        { name: 'Comparing Synthetic and Augmented Training Data for Classifying Satellite Images of Coastal Wetlands', context: '2025 Regional Science Fair & State Science Expo',
          start: '2024-10', end: '2025-04',
          bullets: ['Generated 5,000 synthetic tiles with a diffusion model and compared classifier recall across 3 regions.'] },
      ],
      awards: [
        'Science Fair: 1st Place & State Science Expo Qualifier (2025); Honorable Mention (2024), Environmental Science and Engineering Category Finalist',
        'Math: AMC 12 Honor Roll',
      ],
      skills: { Languages: ['Python', 'R', 'SQL'] },
    });
  });
});
