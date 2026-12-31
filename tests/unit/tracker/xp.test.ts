import { describe, expect, it } from 'vitest';
import { progress } from '@/tracker/xp';

const app = (date: string, status = 'applied') => ({ date, status }) as never;

describe('XP, levels, streak and badges from my application log', () => {
  it('nothing yet: level 1, no XP, no streak', () => {
    expect(progress([], '2026-12-30')).toMatchObject({ level: 1, xp: 0, into: 0, need: 100, streak: 0, badges: [] });
  });
  it('100 XP an application; each level needs 100 more than the last', () => {
    expect(progress([app('2026-12-01')], '2026-12-30')).toMatchObject({ level: 2, into: 0, need: 200 });
    expect(progress(Array.from({ length: 4 }, () => app('2026-12-01')), '2026-12-30')).toMatchObject({ xp: 400, level: 3, into: 100, need: 300 });
  });
  it('interviews and offers are worth more', () => {
    expect(progress([app('2026-12-01', 'interviewing')], '2026-12-30').xp).toBe(250);
    expect(progress([app('2026-12-01', 'offer')], '2026-12-30').xp).toBe(750);
  });
  it('streak: days in a row ending today, or yesterday if none yet today', () => {
    expect(progress([app('2026-12-30'), app('2026-12-29'), app('2026-12-28'), app('2026-12-26')], '2026-12-30').streak).toBe(3);
    expect(progress([app('2026-12-29'), app('2026-12-28')], '2026-12-30').streak).toBe(2);
    expect(progress([app('2026-12-27')], '2026-12-30').streak).toBe(0);
  });
  it('badges at 1, 5, 10, 25… applications, first interview, first offer', () => {
    const p = progress([...Array.from({ length: 5 }, () => app('2026-12-01')), app('2026-12-02', 'interviewing')], '2026-12-30');
    expect(p.badges.map((b) => b.id)).toEqual(['first', 'five', 'interview']);
    expect(p.next).toMatchObject({ id: 'ten', left: 4 });
  });
});
