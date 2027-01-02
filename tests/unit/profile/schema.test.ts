import { describe, expect, it } from 'vitest';
import { ResumeData } from '@/profile/schema';

const order = (jobs: [company: string, start: string, end: string | null, current?: boolean][]) =>
  ResumeData.parse({ experience: jobs.map(([company, start, end, current]) => ({ company, start, end, current })) }).experience.map((j) => j.company);

describe('work experience order', () => {
  it('an ongoing role comes before one that started later and ended', () => {
    expect(order([['ended', '2026-08', '2026-12'], ['ongoing', '2024-01', null, true]])).toEqual(['ongoing', 'ended']);
    expect(order([['ended', '2026-08', '2026-12'], ['ongoing', '2024-01', '', true]])).toEqual(['ongoing', 'ended']);
  });
  it('then latest end date, then latest start date; no dates go last', () => {
    expect(order([['blank', '', ''], ['old', '2022-01', '2023-05'], ['long', '2024-01', '2025-06'], ['short', '2025-06', '2025-06'], ['now-old', '2024-04', null, true], ['now-new', '2026-09', null, true]]))
      .toEqual(['now-new', 'now-old', 'short', 'long', 'old', 'blank']);
  });
});
