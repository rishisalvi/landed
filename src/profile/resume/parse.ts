import { emptyResume, newestFirst, type Education, type Experience, type Project, type ResumeData } from '../schema';
import type { Line } from './lines';

// Local heuristic parser. When unsure it sets needs_review and leaves the field empty; it never invents.

export interface ParseResult {
  resume: ResumeData;
  unparsed: { section: string; text: string }[];
}

type Section = 'experience' | 'education' | 'projects' | 'skills' | 'publications' | 'awards' | 'other';

const HEADINGS: Record<string, Section> = {};
const add = (s: Section, names: string[]) => names.forEach((n) => (HEADINGS[n] = s));
add('experience', ['experience', 'work experience', 'professional experience', 'work history', 'employment', 'employment history', 'relevant experience']);
add('education', ['education', 'academic background']);
add('projects', ['projects', 'selected projects', 'personal projects', 'academic projects']);
add('skills', ['skills', 'technical skills', 'skills and tools', 'core skills']);
add('publications', ['publications', 'papers']);
add('awards', ['awards', 'honors', 'awards and honors', 'honors and awards', 'achievements']);
add('other', ['summary', 'profile', 'objective', 'certifications', 'volunteer', 'volunteering', 'leadership', 'interests', 'references', 'activities']);

const headingOf = (l: Line): Section | null => {
  if (l.bullet || l.text.length > 40) return null;
  const n = l.text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  return HEADINGS[n] ?? null;
};

export const isHeading = (text: string) => headingOf({ text } as Line) !== null;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?`;
const POINT = String.raw`(?:${MON}\s+\d{4}|\d{1,2}/\d{4}|\d{4})`;
const RANGE = new RegExp(String.raw`(Expected\s+)?(${POINT})(?:\s*(?:–|—|-|to)\s*(${POINT}|Present|Current|Now))?`, 'i');

export function toYm(s: string): string {
  const num = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (num) return `${num[2]}-${num[1]!.padStart(2, '0')}`;
  const named = s.match(/^([A-Za-z]+)\.?\s+(\d{4})$/);
  if (named) return `${named[2]}-${String(MONTHS.indexOf(named[1]!.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}`;
  return s; // bare year
}

interface Dates {
  start: string;
  end: string | null; // null = current
  expected: boolean;
  single: boolean;
}

// A bare year ("2025 Regional Science Fair") is weak; ranges and month-years are entry dates.
const strongDate = (text: string) => {
  const m = withYears(text).match(RANGE);
  return !!m && (m[3] !== undefined || /[A-Za-z/]/.test(m[2]!));
};

// "Jun – Aug 2025": both months share the year written once.
const SHARED_YEAR = new RegExp(String.raw`\b(${MON})\s*(–|—|-|to)\s*(${MON})\s+(\d{4})\b`, 'i');
const withYears = (text: string) => text.replace(SHARED_YEAR, '$1 $4 $2 $3 $4');

function takeDates(text: string): { dates: Dates | null; rest: string } {
  text = withYears(text);
  const m = text.match(RANGE);
  if (!m) return { dates: null, rest: text };
  const end = m[3];
  const dates: Dates = {
    start: toYm(m[2]!),
    end: end === undefined ? toYm(m[2]!) : /^(present|current|now)$/i.test(end) ? null : toYm(end),
    expected: !!m[1],
    single: end === undefined,
  };
  return { dates, rest: text.replace(m[0], '\t') };
}

const segments = (text: string) =>
  text
    .split(/\t+|\s+\|\s*|^\|\s*|\s+·\s+|\s+—\s+/)
    .map((s) => s.trim().replace(/^[,|·]\s*|\s*[,|·]$/g, ''))
    .filter(Boolean);

const LOCATION = /^(Remote|Hybrid|On-?site|[A-Z][A-Za-z.' -]+, [A-Z]{2})$/;
const TITLE = /\b(engineer\w*|developer|intern|internship|analyst|scientist|designer|manager|consultant|assistant|associate|lead|director|researcher|specialist|coordinator|architect|administrator|officer|technician|fellow|tutor|programmer|founder|co-founder|head of|president|representative)\b/i;
const SCHOOL = /\b(University|College|Institute|School|Academy|Polytechnic)\b/;
const DEGREE = /^(B\.?S\.?|B\.?A\.?|B\.?Sc\.?|B\.?Eng\.?|M\.?S\.?|M\.?A\.?|M\.?Sc\.?|M\.?Eng\.?|Ph\.?D\.?|MBA|A\.?A\.?|A\.?S\.?|Bachelor|Master|Associate|Doctor|High School Diploma|Diploma|Certificate)\b/i;
const GPA = /,?\s*\bGPA:?\s*(\d\.\d{1,2})(?:\s*\/\s*\d(?:\.\d+)?)?/i;

interface Block {
  header: string[];
  bullets: string[];
}

function blocks(lines: Line[]): Block[] {
  const out: Block[] = [];
  for (const l of lines) {
    const cur = out.at(-1);
    const startsNew =
      !cur || (!l.bullet && (cur.bullets.length > 0 || (strongDate(l.text) && cur.header.some(strongDate))));
    if (l.bullet && cur) cur.bullets.push(l.text);
    else if (startsNew) out.push(l.bullet ? { header: [], bullets: [l.text] } : { header: [l.text], bullets: [] });
    else cur!.header.push(l.text);
  }
  return out;
}

// joined: wrapped headers (long project titles) are one text, so a title split across lines stays whole.
function headerParts(header: string[], joined = false) {
  let dates: Dates | null = null;
  let gpa = '';
  const texts: string[] = [];
  const anyStrong = header.some(strongDate);
  for (const h of header) {
    let text = h;
    const g = text.match(GPA);
    if (g) {
      gpa = g[1]!;
      text = text.replace(g[0], '\t');
    }
    if (!dates && (!anyStrong || strongDate(text))) {
      const d = takeDates(text);
      if (d.dates) {
        dates = d.dates;
        text = joined ? d.rest.trim() : d.rest;
      }
    }
    texts.push(joined ? text.trim() : text);
  }
  const segs = joined ? segments(texts.join(' ')) : texts.flatMap(segments);
  return { dates, gpa, segs };
}

function experience(b: Block): Experience {
  const { dates, segs } = headerParts(b.header);
  const location = segs.filter((s) => LOCATION.test(s));
  const rest = segs.filter((s) => !LOCATION.test(s));
  const titles = rest.filter((s) => TITLE.test(s));
  const companies = rest.filter((s) => !TITLE.test(s));
  // "Blue Heron Labs Portland, OR" can't be split safely, so ask.
  const glued = rest.some((s) => /\s(Remote|[A-Z][a-z]+, [A-Z]{2})$/.test(s));
  const ok = titles.length === 1 && companies.length === 1 && location.length <= 1 && !!dates && !dates.single && !glued;
  return {
    company: companies.length === 1 ? companies[0]! : '',
    title: titles.length === 1 ? titles[0]! : '',
    location: location[0] ?? '',
    start: dates?.start ?? '',
    end: dates ? dates.end : '',
    current: dates?.end === null,
    bullets: b.bullets,
    ...(ok ? {} : { needs_review: true }),
  };
}

function education(b: Block): Education {
  const { dates, gpa, segs } = headerParts(b.header);
  const schools = segs.filter((s) => SCHOOL.test(s) && !DEGREE.test(s));
  const degrees = segs.filter((s) => DEGREE.test(s));
  const deg = degrees[0] ?? '';
  // "B.S. in Computer Science" or "B.S., Computer Science; Statistics"
  const split = deg.match(/^(.+?)(?:,\s+|\s+in\s+)(.+)$/i);
  const ok = schools.length === 1 && degrees.length === 1 && !!dates && segs.length === 2;
  return {
    school: schools.length === 1 ? schools[0]! : '',
    degree: split ? split[1]! : deg,
    majors: split ? split[2]!.split(/\s*;\s*/).filter(Boolean) : [],
    start: dates && !dates.single ? dates.start : '',
    end: dates?.end ?? '',
    expected: dates?.expected ?? false,
    gpa,
    activities: b.bullets,
    ...(ok ? {} : { needs_review: true }),
  };
}

function project(b: Block): Project {
  const { dates, segs } = headerParts(b.header, true);
  return {
    name: segs[0] ?? '',
    context: segs.slice(1).join(', '),
    start: dates?.start ?? '',
    end: dates?.end ?? '',
    bullets: b.bullets,
    ...(segs.length === 0 || segs.length > 2 ? { needs_review: true } : {}),
  };
}

export function parseResume(lines: Line[]): ParseResult {
  const resume = emptyResume();
  const unparsed: ParseResult['unparsed'] = [];
  const bySection = new Map<Section | 'preamble', Line[]>();
  let section: Section | 'preamble' = 'preamble';
  let other = '';
  for (const l of lines) {
    const h = headingOf(l);
    if (h) {
      section = h;
      other = l.text;
      continue;
    }
    if (section === 'other' || section === 'preamble')
      unparsed.push({ section: section === 'other' ? other : 'Top of resume', text: l.text });
    else bySection.set(section, [...(bySection.get(section) ?? []), l]);
  }

  const get = (s: Section) => bySection.get(s) ?? [];
  resume.experience = blocks(get('experience')).map(experience).sort(newestFirst);
  resume.education = blocks(get('education')).map(education);
  resume.projects = blocks(get('projects')).map(project);
  resume.awards = get('awards').map((l) => l.text);
  resume.publications = get('publications').map((l) => {
    const url = l.text.match(/https?:\/\/\S+/)?.[0] ?? '';
    return { citation: l.text, url };
  });

  let category = '';
  for (const l of get('skills')) {
    const m = l.text.match(/^([^:]{1,40}):\s*(.*)$/);
    if (m) category = m[1]!.trim();
    else if (!category) category = 'Skills';
    const items = (m ? m[2]! : l.text).split(/\s*[,;]\s*/).filter(Boolean);
    resume.skills[category] = [...(resume.skills[category] ?? []), ...items];
  }
  return { resume, unparsed };
}
