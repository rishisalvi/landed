import { describe, expect, it } from 'vitest';
import { applyChanges, diff } from '@/profile/diff';
import { emptyProfile, type Profile } from '@/profile/schema';

const job = (company: string, start: string, bullets: string[] = []) => ({
  company, title: 'Engineer', location: '', start, end: null, current: false, bullets,
});
const withJobs = (jobs: ReturnType<typeof job>[]): Profile => {
  const p = emptyProfile();
  p.resumes = [{ id: 'r', label: 'R', keywords: [], file_name: '', resume: { ...p.resumes[0]?.resume, education: [], experience: jobs, publications: [], projects: [], awards: [], skills: {} } }];
  return p;
};

describe('diff', () => {
  it('reports leaf changes by path', () => {
    const a = emptyProfile();
    const b = emptyProfile();
    b.contact.phone = '+1 555 010 0000';
    expect(diff(a, b)).toEqual([{ id: 'contact.phone', op: 'change', before: '', after: '+1 555 010 0000' }]);
  });

  it('matches entries by key, so reordering is no change', () => {
    expect(diff(withJobs([job('A', '2020-01'), job('B', '2021-01')]), withJobs([job('B', '2021-01'), job('A', '2020-01')]))).toEqual([]);
  });

  it('treats a bullet list as one change inside its entry', () => {
    const ids = diff(withJobs([job('A', '2020-01', ['x'])]), withJobs([job('A', '2020-01', ['x', 'y'])])).map((c) => c.id);
    expect(ids).toEqual(['resumes[r].resume.experience[A|2020-01].bullets']);
  });

  it('applies only accepted changes', () => {
    const a = withJobs([job('A', '2020-01'), job('Old', '2019-01')]);
    const b = withJobs([job('A', '2020-01', ['new bullet']), job('New', '2022-01')]);
    a.contact.email = 'a@example.com';
    const changes = diff(a, b);
    expect(changes.map((c) => c.op).sort()).toEqual(['add', 'change', 'change', 'remove']);
    const accepted = new Set(changes.filter((c) => c.op === 'add').map((c) => c.id));
    const out = applyChanges(a, b, accepted);
    expect(out.contact.email).toBe('a@example.com'); // rejected change keeps old value
    expect(out.resumes[0]!.resume.experience.map((j) => j.company)).toEqual(['A', 'Old', 'New']) // kept removal stays in place;
    expect(out.resumes[0]!.resume.experience[0]!.bullets).toEqual([]);
  });

  it('applying every change yields the new value', () => {
    const a = withJobs([job('A', '2020-01')]);
    const b = withJobs([job('B', '2021-01', ['z'])]);
    expect(applyChanges(a, b, new Set(diff(a, b).map((c) => c.id)))).toEqual(b);
  });
});
