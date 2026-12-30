import { match } from '@/rules/match';
import type { FieldDescriptor } from './types';

// Starting without a click (my setting, off by default) only on a page that is clearly a job application:
// a resume upload next to my name or email, or three of my details on a known job site. Never a sign-in or checkout.
export function looksLikeApplication(fields: FieldDescriptor[], ats: string): boolean {
  const got = new Set(fields.map((x) => match(x, { adapter: x.hint })?.field).filter(Boolean));
  if (got.has('password')) return false;
  const me = ['first_name', 'last_name', 'full_name', 'email', 'phone'].filter((k) => got.has(k)).length;
  return (got.has('resume_file') && me >= 1) || (ats !== 'generic' && me >= 3);
}
