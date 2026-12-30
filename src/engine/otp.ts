// One-time codes from my email (my call, 2026-12-29: the one exception to hard rule 5). Only a code from the
// last 10 minutes, in an email that names this company, site or job platform; anything else is left to me.
import { normalize } from '@/rules/normalize';

export type Mail = { from: string; subject: string; snippet: string; time: number };

const MAX_AGE = 10 * 60_000;
const KEY = '(?:verification|security|confirmation|one[- ]time|access|sign[- ]in|login)?\\s*(?:code|passcode|otp|pin)';

// The code in an email's subject or preview, or null.
export function codeIn(text: string): string | null {
  const t = text.replace(/\s+/g, ' ');
  const digits = new RegExp(`${KEY}(?:\\s+is)?\\s*[:\\-]?\\s*((?:\\d[ -]?){3,7}\\d)\\b`, 'i').exec(t) ?? /\b(\d{4,8}) is your\b[^.]{0,40}\b(?:code|passcode|otp|pin)\b/i.exec(t);
  if (digits) return digits[1]!.replace(/[ -]/g, '');
  // Letters and digits ("AB12CD"): capitals only, at least one of each, right after the word code.
  const mixed = new RegExp(`${KEY}(?:\\s+is)?\\s*[:\\-]?\\s*([A-Z0-9]{6,8})\\b`, 'i').exec(t);
  const m = mixed?.[1];
  return m && /[A-Z]/.test(m) && /\d/.test(m) && m === m.toUpperCase() ? m : null;
}

const PLAIN = new Set(['www', 'careers', 'career', 'jobs', 'job', 'apply', 'com', 'net', 'org', 'io', 'co', 'us', 'en', 'myworkdayjobs', 'wd1', 'wd3', 'wd5', 'wd12', 'the', 'inc', 'llc', 'corp', 'company']);

// Words that tie an email to this application: the company, the site's own name, the job platform.
export function hintsFor(p: { host: string; company?: string; ats?: string }): string[] {
  // The platform by its adapter id ("workday" also finds myworkday.com senders, as part of a longer word).
  const words = [...p.host.toLowerCase().split('.'), ...normalize(p.company ?? '').split(' '), ...(p.ats && p.ats !== 'generic' ? [p.ats] : [])];
  return [...new Set(words.filter((w) => w.length >= 3 && !PLAIN.has(w)))];
}

export function findCode(mails: Mail[], hints: string[], now = Date.now()): string | null {
  const recent = mails
    .filter((m) => Number.isFinite(m.time) && now - m.time <= MAX_AGE && m.time - now < 2 * 60_000)
    .filter((m) => {
      const words = normalize(`${m.from} ${m.subject} ${m.snippet}`).split(' ');
      const joined = words.join('');
      return hints.some((h) => words.includes(h) || (h.length >= 6 && joined.includes(h))); // "lever" isn't in "clever"
    })
    .sort((a, b) => b.time - a.time);
  for (const m of recent) {
    const code = codeIn(`${m.subject} ${m.snippet}`);
    if (code) return code;
  }
  return null;
}
