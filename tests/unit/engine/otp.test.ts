import { describe, expect, it } from 'vitest';
import { codeIn, findCode, hintsFor } from '@/engine/otp';

const NOW = new Date(2026, 11, 29, 10, 45).getTime();
const mail = (from: string, subject: string, snippet: string, minsAgo: number) => ({ from, subject, snippet, time: NOW - minsAgo * 60_000 });

describe('codes in email text', () => {
  it.each([
    ['Your verification code is 613067', '613067'],
    ['613067 is your Workday verification code', '613067'],
    ['Use code: 4821 to sign in', '4821'],
    ['Your one-time passcode: AB12CD', 'AB12CD'],
    ['Security code 90 21 77', '902177'],
  ])('%s → %s', (text, code) => expect(codeIn(text)).toBe(code));
  it.each(['Your application for Job 2026-12345 was received', 'Call us at 650 555 0100', 'Order 123456 shipped'])('no code in %s', (text) => expect(codeIn(text)).toBeNull());
});

describe('the code for this site', () => {
  const hints = hintsFor({ host: 'genentech.wd5.myworkdayjobs.com', company: 'Genentech', ats: 'workday' });
  it('newest matching code from the last 10 minutes', () => {
    const inbox = [
      mail('Genentech <noreply@myworkday.com>', 'Verify your email', 'Your verification code is 111111', 1),
      mail('Genentech <noreply@myworkday.com>', 'Verify your email', 'Your verification code is 222222', 4),
    ];
    expect(findCode(inbox, hints, NOW)).toBe('111111');
  });
  it('not from another company or site', () => {
    expect(findCode([mail('Bank <alerts@bank.com>', 'Sign-in code', 'Your code is 333333', 1)], hints, NOW)).toBeNull();
  });
  it('not older than 10 minutes', () => {
    expect(findCode([mail('Genentech <noreply@myworkday.com>', 'Code', 'Your verification code is 444444', 12)], hints, NOW)).toBeNull();
  });
  it('the platform name counts (Workday sends for the company)', () => {
    expect(findCode([mail('Workday <noreply@myworkday.com>', 'Your code', 'Verification code: 555555', 2)], hints, NOW)).toBe('555555');
  });
  it('an email with a time it could not read is not used', () => {
    expect(findCode([{ from: 'Genentech', subject: 'Code', snippet: 'Your code is 666666', time: NaN }], hints, NOW)).toBeNull();
  });
});

describe('reading the Gmail inbox list', () => {
  it('sender, subject, preview and time of each row', async () => {
    const { readGmailList } = await import('@/adapters/gmail');
    document.body.innerHTML = `<table><tr class="zA"><td><span email="noreply@myworkday.com">Genentech</span></td><td><span class="bog">Verify your email</span><span class="y2"> - Your verification code is 613067</span></td><td class="xW"><span title="Tue, Dec 29, 2026, 10:42 AM">10:42 AM</span></td></tr></table>`;
    const [m] = readGmailList(document);
    expect(m).toMatchObject({ from: 'Genentech noreply@myworkday.com', subject: 'Verify your email' });
    expect(m!.time).toBe(new Date(2026, 11, 29, 10, 42).getTime());
    expect(findCode([m!], hintsFor({ host: 'genentech.wd5.myworkdayjobs.com', company: 'Genentech', ats: 'workday' }), new Date(2026, 11, 29, 10, 45).getTime())).toBe('613067');
  });
});

describe('code fields', () => {
  it.each(['Verification code', 'Enter the code', 'Security code', 'One-time passcode', '6-digit code', 'OTP', 'Email verification code'])('"%s" is a code field', async (label) => {
    const { match } = await import('@/rules/match');
    expect(match({ label })?.field).toBe('otp_code');
  });
  it.each(['Password', 'Confirm password', 'Passcode'])('"%s" is still a password', async (label) => {
    const { match } = await import('@/rules/match');
    expect(match({ label })?.field).toBe('password');
  });
  it('autocomplete one-time-code', async () => {
    const { match } = await import('@/rules/match');
    expect(match({ label: 'x', autocomplete: 'one-time-code' })?.field).toBe('otp_code');
  });
  it('six single-digit boxes are one code field, filled a digit each', async () => {
    const { scan } = await import('@/engine/scan');
    const { fillOne } = await import('@/engine/fill');
    document.body.innerHTML = `<form><p id="h">Enter the 6-digit code we emailed you</p><div role="group" aria-labelledby="h">${[1, 2, 3, 4, 5, 6].map((i) => `<input maxlength="1" inputmode="numeric" aria-label="Digit ${i}">`).join('')}</div></form>`;
    const s = scan(document, () => true);
    expect(s.fields).toHaveLength(1);
    expect(s.fields[0]!.label).toMatch(/code/i);
    await fillOne(s.els.get(s.fields[0]!.id)!, { id: s.fields[0]!.id, type: 'text', value: '613067' });
    expect([...document.querySelectorAll('input')].map((i) => i.value).join('')).toBe('613067');
  });
});

describe('Gmail’s unread-mail feed', () => {
  it('sender, subject, preview and time of each entry', async () => {
    const { parseAtom } = await import('@/engine/otp');
    const xml = `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Gmail - Inbox</title>
      <entry><title>Verify your email &amp; continue</title><summary>Your verification code is 613067. It expires in 10 minutes.</summary>
      <issued>2026-12-29T18:42:00Z</issued><author><name>Genentech</name><email>noreply@myworkday.com</email></author></entry>
      <entry><title>Hello</title><summary>Nothing here</summary><issued>2026-12-29T18:00:00Z</issued><author><name>A Friend</name><email>f@example.com</email></author></entry></feed>`;
    const mails = parseAtom(xml);
    expect(mails).toHaveLength(2);
    expect(mails[0]).toMatchObject({ from: 'Genentech noreply@myworkday.com', subject: 'Verify your email & continue', snippet: 'Your verification code is 613067. It expires in 10 minutes.' });
    expect(mails[0]!.time).toBe(Date.UTC(2026, 11, 29, 18, 42));
  });
  it('names the account a feed belongs to', async () => {
    const { feedAccount } = await import('@/engine/otp');
    expect(feedAccount('<feed><title>Gmail - Inbox for jordan.rivera@example.com</title></feed>')).toBe('jordan.rivera@example.com');
    expect(feedAccount('<feed><title>Gmail - Inbox</title></feed>')).toBeNull();
  });
  it('not a feed (signed out, a login page): nothing', async () => {
    const { parseAtom } = await import('@/engine/otp');
    expect(parseAtom('<html><body>Sign in</body></html>')).toEqual([]);
  });
});
