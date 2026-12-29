import type { Adapter } from '../types';

// Any site without its own adapter. Knows nothing site-specific.
export const generic: Adapter = {
  id: 'generic',
  matches: () => true,
  jobInfo: (doc) => ({
    role: doc.querySelector('h1')?.textContent?.trim() || undefined,
    company: doc.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content || undefined,
  }),
};
