import type { Profile, ResumeData } from '@/profile/schema';

// Profile facts Claude may draw on, each with an ID it must cite. Deliberately excludes contact details,
// demographics, eligibility, age and salary (SPEC §6, hard rule 4).
export interface Fact {
  id: string;
  text: string;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/g;

// Contact details can still hide inside free text (a bullet with an email, a pasted resume).
export function scrub(text: string, profile?: Profile): string {
  let t = text.replace(EMAIL, '[email removed]').replace(URL_RE, '[link removed]').replace(PHONE, (m) => (/\d{7,}/.test(m.replace(/\D/g, '')) ? '[phone removed]' : m));
  if (profile) {
    const c = profile.contact;
    for (const s of [c.last_name, c.address.street, c.address.postal_code].filter((x) => x.trim().length > 2)) t = t.split(s).join('[removed]');
  }
  return t;
}

const span = (start: string, end: string | null | undefined, current?: boolean) =>
  [start, current || end === null ? 'present' : end].filter(Boolean).join(' to ');

export function factsFrom(profile: Profile, resume: ResumeData): Fact[] {
  const out: Fact[] = [];
  const add = (id: string, text: string) => text.trim() && out.push({ id, text: scrub(text.trim(), profile) });
  resume.experience.forEach((e, i) => {
    add(`E${i + 1}`, `${e.title} at ${e.company}${e.client ? ` (client: ${e.client})` : ''}, ${span(e.start, e.end, e.current)}${e.location ? `, ${e.location}` : ''}`);
    e.bullets.forEach((b, j) => add(`E${i + 1}.${j + 1}`, b));
  });
  resume.education.forEach((d, i) => {
    add(`D${i + 1}`, `${d.degree}${d.majors.length ? ` in ${d.majors.join(' and ')}` : ''} at ${d.school}${d.end ? `, ${d.expected ? 'expected ' : ''}${d.end}` : ''}`);
    d.activities.forEach((a, j) => add(`D${i + 1}.${j + 1}`, a));
  });
  resume.projects.forEach((p, i) => {
    add(`P${i + 1}`, `Project: ${p.name}${p.context ? ` (${p.context})` : ''}`);
    p.bullets.forEach((b, j) => add(`P${i + 1}.${j + 1}`, b));
  });
  resume.publications.forEach((p, i) => add(`U${i + 1}`, `Publication: ${p.citation}`));
  resume.awards.forEach((a, i) => add(`A${i + 1}`, `Award: ${a}`));
  Object.entries(resume.skills).forEach(([cat, list], i) => add(`S${i + 1}`, `Skills${cat ? ` (${cat})` : ''}: ${list.join(', ')}`));
  if (profile.education_extras.coursework.length) add('C1', `Coursework: ${profile.education_extras.coursework.join(', ')}`);
  profile.extra_facts.forEach((f, i) => add(`X${i + 1}`, f));
  return out;
}
