import type { PageInfo } from '@/engine/messages';
import type { ResumeEntry } from './schema';
import { tokens } from '@/rules/normalize';

// The resume whose keywords best match the job on this page; the first one when none match.
export function pickResume(resumes: ResumeEntry[], page: PageInfo | null): string {
  const words = new Set(tokens(`${page?.job.role ?? ''} ${page?.job.description ?? ''}`));
  let best = resumes[0]?.id ?? '';
  let score = 0;
  for (const r of resumes) {
    const s = r.keywords.filter((k) => tokens(k).every((t) => words.has(t))).length;
    if (s > score) [best, score] = [r.id, s];
  }
  return best;
}
