import type { Application } from './log';

// The game layer, worked out from the application log on the fly: nothing extra is stored.
const XP: Record<string, number> = { applied: 100, interviewing: 250, offer: 750, rejected: 100, withdrawn: 100 };

export const BADGE_LIST = [
  { id: 'first', name: 'First quest', at: 1 },
  { id: 'five', name: 'Party of five', at: 5 },
  { id: 'ten', name: 'Double digits', at: 10 },
  { id: 'twentyfive', name: 'Grinder', at: 25 },
  { id: 'fifty', name: 'Half century', at: 50 },
  { id: 'hundred', name: 'Centurion', at: 100 },
] as const;

export type Badge = { id: string; name: string };

const dayBefore = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

export function progress(apps: Pick<Application, 'date' | 'status'>[], today: string) {
  const xp = apps.reduce((n, a) => n + (XP[a.status] ?? 100), 0);
  // Level L needs 100·L XP to clear, so reaching L takes 50·L·(L−1) in all.
  let level = 1;
  while (50 * (level + 1) * level <= xp) level++;
  const into = xp - 50 * level * (level - 1);

  const days = new Set(apps.map((a) => a.date));
  let d = days.has(today) ? today : dayBefore(today);
  let streak = 0;
  while (days.has(d)) {
    streak++;
    d = dayBefore(d);
  }

  const n = apps.length;
  const badges: Badge[] = BADGE_LIST.filter((b) => n >= b.at).map(({ id, name }) => ({ id, name }));
  if (apps.some((a) => a.status === 'interviewing' || a.status === 'offer')) badges.push({ id: 'interview', name: 'Boss fight' });
  if (apps.some((a) => a.status === 'offer')) badges.push({ id: 'offer', name: 'Landed it' });
  const up = BADGE_LIST.find((b) => n < b.at);
  return { xp, level, into, need: 100 * level, streak, badges, next: up ? { id: up.id, name: up.name, left: up.at - n } : null };
}
