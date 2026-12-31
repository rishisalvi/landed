import type { ResumeData } from './schema';

// Job match: the skill words in a job description, and which of them my resume already has.
// Only a comparison: it never adds anything to my resume or answers.

// Common skills written as ordinary words ("Python", "excel"), matched whatever their case.
const SKILLS = [
  'python', 'java', 'javascript', 'typescript', 'sql', 'nosql', 'excel', 'tableau', 'figma', 'react', 'angular', 'vue', 'node.js', 'django', 'flask',
  'spring', 'kubernetes', 'docker', 'terraform', 'linux', 'git', 'spark', 'hadoop', 'kafka', 'airflow', 'snowflake', 'swift', 'kotlin', 'rust', 'golang',
  'scala', 'ruby', 'rails', 'php', 'matlab', 'r', 'c', 'c++', 'c#', '.net', 'html', 'css', 'graphql', 'rest', 'aws', 'azure', 'gcp', 'pytorch',
  'tensorflow', 'pandas', 'numpy', 'scikit-learn', 'machine learning', 'deep learning', 'computer vision', 'nlp', 'data analysis', 'statistics',
  'salesforce', 'jira', 'agile', 'scrum', 'ci/cd', 'microservices', 'distributed systems', 'embedded', 'verilog', 'fpga', 'cad', 'solidworks',
  'autocad', 'labview', 'simulink', 'ansys', 'power bi', 'looker', 'dbt', 'postgresql', 'mysql', 'mongodb', 'redis', 'elasticsearch',
];
// Short capitals that are not skills: places, laws, degrees, company words.
const NOT_SKILLS = new Set(['us', 'usa', 'u.s', 'eeo', 'eoe', 'hr', 'pto', 'ok', 'id', 'ii', 'iii', 'iv', 'llc', 'inc', 'faq', 'ada', 'ofccp', 'vevraa', 'bs', 'ba', 'ms', 'ma', 'mba', 'phd', 'gpa', 'ceo', 'cto', 'cfo', 'vp', 'ca', 'ny', 'tx', 'wa', 'dc', 'uk', 'eu', 'am', 'pm', 'est', 'pst', 'it', 'a', 'i']);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A whole word or phrase, so "r" is not found inside "react" and "c" not inside "c++".
const find = (text: string, term: string) => text.match(new RegExp(`(?:^|[^a-z0-9+#.])(${esc(term)})(?![a-z0-9+#])`, 'i'))?.[1];
const has = (text: string, term: string) => find(text, term) !== undefined;

export function jobTerms(jd: string, company = ''): string[] {
  const out = new Map<string, string>(); // lower case → as written
  for (const s of SKILLS) {
    const w = s.length > 1 ? find(jd, s) : jd.match(new RegExp(`(?:^|[\\s,(/])(${s.toUpperCase()})(?=[\\s,)/]|$)`))?.[1]; // one-letter skills only as a capital on their own
    if (w) out.set(s, w);
  }
  // Acronyms (SQL, AWS) and mixed-case names (PyTorch, TypeScript, Node.js): as the page writes them.
  for (const m of jd.matchAll(/\b([A-Z][A-Z0-9]{1,5}|[A-Z][a-z]+[A-Z][A-Za-z]+|[A-Za-z]+\.js)\b/g)) {
    const w = m[1]!;
    if (!out.has(w.toLowerCase()) && !NOT_SKILLS.has(w.toLowerCase()) && !(company && company.toLowerCase().includes(w.toLowerCase()))) out.set(w.toLowerCase(), w);
  }
  return [...out.values()];
}

export function resumeText(r: ResumeData): string {
  return [
    ...Object.entries(r.skills ?? {}).flatMap(([k, v]) => [k, ...v]),
    ...r.experience.flatMap((j) => [j.title, j.company, ...j.bullets]),
    ...r.projects.flatMap((p) => [p.name, p.context, ...p.bullets]),
    ...r.awards, ...r.publications.map((x) => x.citation),
    ...r.education.flatMap((e) => [e.degree, ...e.majors, ...e.activities]),
  ].join(' \n ');
}

export interface JobMatch { found: string[]; missing: string[]; score: number }

export function jobMatch(jd: string, resume: ResumeData, company?: string): JobMatch | null {
  const terms = jobTerms(jd, company);
  if (terms.length < 3) return null; // too few to say anything
  const text = resumeText(resume);
  const found = terms.filter((t) => has(text, t));
  return { found, missing: terms.filter((t) => !found.includes(t)), score: Math.round((100 * found.length) / terms.length) };
}
