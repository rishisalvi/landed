import { describe, expect, it } from 'vitest';
import { jobMatch, jobTerms } from '@/profile/jobmatch';
import { ResumeData } from '@/profile/schema';

const resume = ResumeData.parse({
  experience: [{ company: 'Lakeside Labs', title: 'Software Intern', bullets: ['Built a React dashboard in TypeScript', 'Wrote SQL reports'] }],
  skills: { Languages: ['Python', 'C++'] },
});
const JD = 'Acme is hiring in the US. You know Python, SQL and C++, and have used AWS, Kubernetes and PyTorch. React is a plus. EEO employer. BS required.';

describe('job match', () => {
  it('finds skill words, as the page writes them, and skips places, laws, degrees and the company', () => {
    const t = jobTerms(JD, 'Acme');
    expect(t).toEqual(expect.arrayContaining(['Python', 'SQL', 'C++', 'Kubernetes', 'React', 'AWS', 'PyTorch']));
    expect(t.map((x) => x.toLowerCase())).not.toEqual(expect.arrayContaining(['us']));
    expect(t.map((x) => x.toLowerCase()).some((x) => ['eeo', 'bs', 'acme'].includes(x))).toBe(false);
  });
  it('splits them into found on my resume and missing', () => {
    const m = jobMatch(JD, resume, 'Acme')!;
    expect(m.found).toEqual(expect.arrayContaining(['Python', 'SQL', 'C++', 'React']));
    expect(m.missing).toEqual(expect.arrayContaining(['AWS', 'Kubernetes', 'PyTorch']));
    expect(m.score).toBe(Math.round((100 * m.found.length) / (m.found.length + m.missing.length)));
  });
  it('whole words only: "r" is not inside "react", "c" not inside "c++"', () => {
    expect(jobTerms('We use React and C++ daily.')).not.toEqual(expect.arrayContaining(['R', 'C']));
    expect(jobTerms('We use React, C++ and Rust daily.')).toEqual(['React', 'Rust', 'C++']);
    expect(jobTerms('Skills: R, Python, SQL')).toContain('R');
  });
  it('says nothing about a description with too few skills', () => {
    expect(jobMatch('Join our friendly team.', resume)).toBeNull();
  });
});
