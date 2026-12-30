import type { Mail } from '@/engine/otp';

// The Gmail inbox list, read only when a run asks for a one-time code: sender, subject, preview and time of
// the newest rows. Read in place; the tab is never switched to, and nothing leaves the browser.
export const isGmail = (loc: Location) => loc.hostname === 'mail.google.com';

export function readGmailList(doc: Document, max = 15): Mail[] {
  return [...doc.querySelectorAll<HTMLElement>('tr.zA')].slice(0, max).map((row) => {
    const sender = row.querySelector<HTMLElement>('span[email]');
    const title = row.querySelector<HTMLElement>('td.xW span[title], .xW [title]')?.title ?? '';
    return {
      from: `${sender?.textContent ?? ''} ${sender?.getAttribute('email') ?? ''}`.trim(),
      subject: row.querySelector('.bog')?.textContent?.trim() ?? '',
      snippet: row.querySelector('.y2')?.textContent?.trim() ?? '',
      time: new Date(title.replace(' at ', ', ')).getTime(), // "Tue, Dec 29, 2026, 10:42 AM"; unreadable → NaN, not used
    };
  });
}
