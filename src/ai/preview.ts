import type { Profile } from '@/profile/schema';
import { isHeading } from '@/profile/resume/parse';
import { scrub } from './facts';

// "Parse with Claude": the preview I see is exactly what is sent. The header block above the first section
// (name, contact line) is dropped, my saved names are masked, and emails, links and phone numbers removed.
export function resumePreview(text: string, profile: Profile): string {
  const lines = text.split('\n');
  const first = lines.findIndex((l) => isHeading(l.trim()));
  let t = lines.slice(first > 0 ? first : 1).join('\n');
  for (const n of [profile.contact.first_name, profile.contact.preferred_name].filter((x) => x.trim().length > 1))
    t = t.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), '[name]');
  return scrub(t, profile);
}
