import type { Adapter } from '../types';

// Any site without its own adapter. Knows nothing site-specific.
export const generic: Adapter = {
  id: 'generic',
  matches: () => true,
  jobInfo: (doc) => ({
    role: doc.querySelector('h1')?.textContent?.trim() || undefined,
    company: doc.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content || undefined,
    description: description(doc),
  }),
};

// The longest description-like block on the page, outside any form.
function description(doc: Document): string | undefined {
  const blocks = [...doc.querySelectorAll('[class*="description" i], [id*="description" i], [class*="job-details" i], article')].filter((e) => !e.closest('form') && !e.querySelector('form'));
  const best = blocks.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).sort((a, b) => b.length - a.length)[0];
  return best ? best.slice(0, 12_000) : undefined;
}
