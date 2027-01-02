import type { Decision, FieldDescriptor, FieldMatch, PauseReason } from '@/engine/types';
import type { Policy, Profile, ResumeData, Rule } from '@/profile/schema';
import { FIELD_BY_ID, NEVER_ANSWER, sensitivityOf } from './fields';
import { normalize } from './normalize';
import { GLYPH } from '@/profile/resume/lines';
import { aliasesOf, hasYesNo, isDecline, matchOption, pickHeard, pickTypeahead } from './options';
import { renderAnswer, type SavedAnswer } from './saved';

export interface ResolveCtx {
  profile: Profile;
  resume: ResumeData; // the resume picked for this run
  ats?: string;
  company?: string;
  role?: string;
  jobCountry?: string; // from the job's location, when the adapter knows it
  runRules?: Record<string, Rule>; // "only this time"
  saved?: SavedAnswer[];
  resumeFile?: string; // name of the stored file for the picked resume
  transcriptFile?: string;
  referencesFile?: string;
  otp?: string; // a one-time code found in my email for this site, this step
}

type Value = string | number | boolean | string[] | null;
type Field = Pick<FieldDescriptor, 'label' | 'type' | 'options' | 'maxLength' | 'required' | 'currentValue' | 'repeatIndex' | 'dateFormat' | 'datePart'> & Partial<Pick<FieldDescriptor, 'section'>>;

const PAUSE: Record<string, PauseReason> = {
  signature: 'signature',
  attestation: 'attestation',
  government_id: 'sensitive_id',
  password: 'account',
};

const blank = (v: Value) => v === null || v === '' || (Array.isArray(v) && v.length === 0);
const hasValue = (v: FieldDescriptor['currentValue']) => (Array.isArray(v) ? v.length > 0 : !!v && v.trim() !== '');

// The key a rule is stored under: canonical id, custom field key, or `saved_answers` for the whole bank.
export const ruleKey = (field: string) =>
  field.startsWith('custom:') ? field.slice(7) : field.startsWith('saved:') ? 'saved_answers' : field;

function gpaOf(ctx: ResolveCtx): string {
  return ctx.profile.education_extras.gpa || ctx.resume.education[0]?.gpa || '';
}

function eligibilityFor(m: FieldMatch, ctx: ResolveCtx) {
  const blocks = ctx.profile.eligibility;
  // Country: stated in the question, else the job's location. Never assumed from my profile.
  const country = m.country ?? ctx.jobCountry;
  // No country anywhere: my only saved block is the answer, and the caller marks it for review.
  if (!country) return blocks.length === 1 ? blocks[0]! : null;
  const names = aliasesOf(normalize(country)); // "US" and "United States" are the same block
  return blocks.find((b) => names.includes(normalize(b.country))) ?? null;
}

// My links for a list of website boxes (Workday's "Websites 1", "Websites 2"): one each, no LinkedIn (it has its own box).
export const websiteLinks = (p: ResolveCtx['profile']) => [...new Set([p.links.website, p.links.portfolio, p.links.github].map((l) => l.trim()).filter(Boolean))];

export function valueOf(m: FieldMatch, f: Field, ctx: ResolveCtx): Value {
  const { profile: p, resume: r } = ctx;
  const id = m.field;
  if (id.startsWith('custom:')) return p.custom_fields.find((c) => `custom:${c.key}` === id)?.value ?? null;
  if (id.startsWith('saved:')) {
    const s = ctx.saved?.find((x) => `saved:${x.id}` === id);
    return s ? renderAnswer(s.answer, { company: ctx.company, role: ctx.role }) : null;
  }
  if (NEVER_ANSWER.has(id)) return null;

  const edu = r.education[f.repeatIndex ?? 0];
  const job = r.experience[f.repeatIndex ?? 0];
  const current = r.experience.find((j) => j.current);
  const c = p.contact;
  const elig = () => eligibilityFor(m, ctx);

  switch (id) {
    case 'first_name': return c.first_name;
    case 'last_name': return c.last_name;
    case 'middle_name': return c.middle_name;
    case 'full_name': {
      // A legal name is the whole name; a plain "Name" is first and last.
      if (!c.first_name || !c.last_name) return '';
      const middle = c.middle_name && /\blegal\b/i.test(f.label) ? ` ${c.middle_name}` : '';
      return `${c.first_name}${middle} ${c.last_name}`;
    }
    case 'preferred_name': return c.preferred_name || (f.required === 'yes' ? c.first_name : ''); // required: my first name
    case 'email': return c.email;
    // The number without its country code (my call, 2026-12-31): forms default to US. A phone group with its own
    // code list still gets the whole number, and picks the code from it there.
    case 'phone': return f.type === 'phone' ? c.phone : c.phone.replace(/^\+\d{1,3}[\s.-]*/, '');
    case 'phone_type': return c.phone_type;
    case 'phone_country_code': {
      // "+1" alone is shared by 25 countries in a dial-code list; with the country it is one option.
      const code = c.phone.match(/^\+\d{1,3}/)?.[0];
      // No code saved with my number (I keep it without +1): my country alone finds "United States +1".
      return code ? (c.address.country ? `${c.address.country} ${code}` : code) : c.address.country || null;
    }
    // An address lookup lists the same street in many towns: the city goes along, so only my town's suggestion is picked.
    case 'street': return f.type === 'typeahead' && c.address.city && !hasValue(f.currentValue) ? `${c.address.street}, ${c.address.city}` : c.address.street;
    case 'city': return c.address.city;
    case 'state': return c.address.state;
    case 'postal_code': return c.address.postal_code;
    case 'country': return c.address.country;
    case 'location': return c.address.city && c.address.state ? `${c.address.city}, ${c.address.state}` : '';
    case 'linkedin': return p.links.linkedin;
    case 'github': return p.links.github;
    case 'portfolio': return p.links.portfolio || p.links.website;
    case 'website':
    case 'other_link':
      if (/\b(web ?sites?|links?)\b/i.test(f.section ?? '') && /^(url|link|web ?site( url)?)$/i.test(f.label.trim())) return websiteLinks(p)[f.repeatIndex ?? 0] ?? null;
      return p.links.website;
    case 'publications': return r.publications.map((x) => (x.url ? `${x.citation} ${x.url}` : x.citation)).join('\n');
    case 'school': return edu?.school ?? null;
    case 'degree': return edu?.degree ?? null;
    case 'major': return edu?.majors.join('; ') ?? null;
    case 'highest_completed': return p.education_extras.highest_completed;
    case 'edu_start': return edu?.start ?? null;
    case 'edu_end': return edu?.end ?? null;
    case 'gpa': return gpaOf(ctx);
    case 'gpa_scale': return p.education_extras.gpa_scale;
    case 'coursework': return p.education_extras.coursework;
    case 'school_location': return p.education_extras.school_location.trim() || null;
    case 'graduation_date': return p.education_extras.graduation_date || r.education[0]?.end || '';
    case 'exp_company': return job?.company ?? null;
    case 'exp_title': return job?.title ?? null;
    case 'exp_location': return job?.location ?? null;
    case 'exp_start': return job?.start ?? null;
    case 'exp_end': return job && !job.current ? job.end : null;
    case 'exp_current': return job ? job.current : null;
    case 'exp_description': return job?.bullets.length ? bulletsFit(job.bullets, f.maxLength, f.type === 'text' ? ' ' : '\n') : null;
    case 'current_company': return current?.company ?? null; // a past job is not a current one
    case 'current_title': return current?.title ?? null;
    case 'earliest_start': return p.availability.earliest_start;
    case 'relocate': return p.availability.willing_to_relocate;
    case 'local_to': return localTo(f.label, [p.contact.address.city, p.contact.address.state].filter(Boolean).join(', '));
    case 'work_in_office': {
      // In the office at all (hybrid or on site): yes if I take either; only remote: no; nothing saved: ask me.
      const modes = p.availability.work_modes;
      return modes.length ? modes.includes('onsite') || modes.includes('hybrid') : null;
    }
    case 'travel_percent': return p.availability.travel_percent;
    case 'willing_to_travel': {
      // "up to 25%" against the most I'll travel; no amount asked: any travel at all.
      const most = p.availability.travel_percent;
      if (most === null) return null;
      const asked = Number(/(\d{1,3})\s*%/.exec(f.label)?.[1] ?? 1);
      return most >= asked;
    }
    case 'currently_enrolled': {
      if (!r.education.length) return null;
      const now = new Date().toISOString().slice(0, 7);
      return r.education.some((e) => e.expected || (!!e.end && e.end >= now));
    }
    // "Will you have completed one year of your current degree before the internship?": from my current school's
    // start date. A year or more before today is a Yes (the internship is later still); later or unknown is mine.
    case 'year_of_study_done': {
      const now = new Date();
      const cutoff = `${now.getFullYear() - 1}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const cur = r.education.find((e) => e.expected || (!!e.end && e.end >= now.toISOString().slice(0, 7)));
      return cur?.start && /^\d{4}-\d{2}/.test(cur.start) && cur.start <= cutoff ? true : null;
    }
    // "Returning to an undergraduate or graduate program after the internship?": the level of the degree I'm in now.
    case 'returning_program_level': {
      const now = new Date().toISOString().slice(0, 7);
      const cur = r.education.find((e) => e.expected || (!!e.end && e.end >= now));
      if (!cur) return null;
      if (/\b(master|m\.?s\.?|m\.?a\.?|mba|m\.?eng|ph\.? ?d|doctor|graduate)\b/i.test(cur.degree)) return 'Graduate';
      return /\b(bachelor|b\.?s\.?|b\.?a\.?|b\.?eng|associate|undergraduate)\b/i.test(cur.degree) ? 'Undergraduate' : null;
    }
    // "Does the deemed export rule affect your employment?": it covers foreign nationals only, so a US citizen or
    // permanent resident (as I saved it) is a No; anything else is mine.
    case 'deemed_export': {
      const us = /^(united states|usa?|u\.s\.a?\.?|united states of america)$/i;
      const citizen = us.test(p.citizenship.split(';')[0]?.trim() ?? '');
      const resident = p.eligibility.some((e) => us.test(e.country.trim()) && /\b(citizen|permanent resident|green card)\b/i.test(e.visa_status));
      return citizen || resident ? false : null;
    }
    case 'salary': return p.compensation.text_answer || p.compensation.target;
    // "What is your current work authorization?" with statuses, not Yes/No: my saved status, never inferred.
    case 'authorized_to_work': return f.options?.length && !hasYesNo(f.options) ? elig()?.visa_status || null : elig()?.authorized_to_work ?? null;
    case 'sponsorship_now': return elig()?.needs_sponsorship_now ?? null;
    // CPT/OPT: Yes on a student visa or OPT; No when I'm authorized and need no sponsorship on no visa; else mine.
    case 'needs_cpt_opt': {
      const e = elig();
      if (!e) return null;
      if (e.on_opt || /\bf ?-?1\b|student visa|\bcpt\b|\bopt\b/i.test(e.visa_status)) return true;
      return e.authorized_to_work === true && e.needs_sponsorship_now === false && e.needs_sponsorship_future === false && !e.visa_status.trim() ? false : null;
    }
    // "GPA of 3.0 or higher?": my saved GPA against the number asked (a 4.0 scale unless the question says otherwise).
    case 'gpa_at_least': {
      const want = Number(f.label.match(/\b(\d\.\d{1,2})\b(?!\s*scale)/)?.[1]);
      const mine = Number.parseFloat(gpaOf(ctx));
      const scale = Number.parseFloat(p.education_extras.gpa_scale || '4') || 4;
      return Number.isFinite(want) && Number.isFinite(mine) && scale === 4 ? mine >= want : null;
    }
    case 'on_opt': return elig()?.on_opt ?? null;
    case 'stem_opt_eligible': return elig()?.stem_opt_eligible ?? null;
    case 'sponsorship_now_or_future': {
      const e = elig();
      if (!e) return null;
      if (e.needs_sponsorship_now === true || e.needs_sponsorship_future === true) return true;
      return e.needs_sponsorship_now === false && e.needs_sponsorship_future === false ? false : null;
    }
    case 'visa_status': return elig()?.visa_status ?? null;
    // Only what I saved: the citizenship setting, or a visa status that says citizen ("US Citizen" → that country).
    case 'citizenship': return p.citizenship.split(';')[0]?.trim() || (p.eligibility.find((e) => /\bcitizen\b/i.test(e.visa_status))?.country ?? null);
    case 'over_18': return p.age.over_18;
    case 'over_21': return p.age.over_21;
    case 'date_of_birth': return p.age.date_of_birth;
    case 'how_did_you_hear': return p.common_answers.how_did_you_hear.trim() || p.common_answers.how_did_you_hear_order[0] || null;
    // Unset: No, when the company is named and isn't on my resume (resolve asks me when it is).
    case 'worked_here_before': return p.common_answers.worked_here_before ?? (ctx.company ? false : null);
    case 'meets_qualifications': return p.common_answers.meets_qualifications;
    case 'internship_experience': return p.common_answers.internship_experience;
    case 'full_time_ok': return p.common_answers.full_time_ok ?? true; // profiles saved before this default have null
    case 'drivers_license': case 'background_check': case 'security_clearance': case 'non_compete': case 'thesis_required': case 'consider_other_roles': case 'sms_consent': case 'company_relationship': case 'needs_accommodation': case 'nights_weekends': case 'government_employee': case 'marketing_opt_in':
      return p.common_answers[m.field as 'drivers_license'];
    case 'skill_experience':
    case 'skills_select': {
      // A yes/no about named skills; or a list of skills ("Which of these are you proficient in?").
      if (m.field === 'skill_experience' && !(f.options?.length && !hasYesNo(f.options))) return hasSkills(f.label, r.skills);
      // Only the options that are on my resume; none: mine to answer.
      const mine = mySkills(r.skills);
      const hits = (f.options ?? []).filter((o) => mine.has(skillKey(o)));
      return hits.length ? hits : null;
    }
    case 'years_experience': return p.common_answers.years_experience;
    case 'ai_screening_consent': return p.common_answers.ai_screening_consent;
    case 'terminated_before': return p.common_answers.terminated_before;
    case 'language': return p.languages[f.repeatIndex ?? 0]?.language ?? null;
    case 'language_fluent': return p.languages[f.repeatIndex ?? 0]?.fluent ?? null;
    case 'language_level': return p.languages[f.repeatIndex ?? 0]?.level ?? null;
    case 'relatives_at_company': return p.common_answers.relatives_at_company;
    case 'gender': return p.demographics.gender;
    case 'race_ethnicity': return p.demographics.race_ethnicity;
    case 'hispanic_latino': return p.demographics.hispanic_latino;
    case 'veteran_status': return p.demographics.veteran_status;
    case 'disability_status': return p.demographics.disability_answer.trim() || p.demographics.disability_status;
    case 'otp_code': return ctx.otp ?? null;
    case 'todays_date': return today(f.type === 'date' || !!f.datePart || !!f.dateFormat);
    case 'sexual_orientation':
    case 'transgender': return 'decline'; // no profile field: only ever declined
    case 'pronouns': return c.pronouns;
    case 'resume_file': return ctx.resumeFile ?? null; // the engine uploads the stored file itself
    case 'transcript_file': return ctx.transcriptFile ?? null;
    case 'references_file': return f.type === 'file' ? ctx.referencesFile ?? null : null; // never a file name typed into a box
    case 'cover_letter': return null; // Phase 6 drafts
    default: return null;
  }
}

// Precedence, highest first: this run, company, ATS, field. A rule whose `when` fails is skipped.
export function pickRule(key: string, ctx: ResolveCtx): { rule: Rule; level: 'run' | 'company' | 'ats' | 'field' } | null {
  const rules = ctx.profile.rules;
  const companyRules = Object.entries(rules.companies).find(([name]) => ctx.company && normalize(name) === normalize(ctx.company))?.[1];
  const levels = [
    ['run', ctx.runRules?.[key]],
    ['company', companyRules?.[key]],
    ['ats', ctx.ats ? rules.ats[ctx.ats]?.[key] : undefined],
    ['field', rules.fields[key]],
  ] as const;
  for (const [level, rule] of levels) if (rule && when(rule, ctx)) return { rule, level };
  return null;
}

function when(rule: Rule, ctx: ResolveCtx): boolean {
  const w = rule.when;
  if (!w) return true;
  if (w.gpa_at_least !== undefined && !(parseFloat(gpaOf(ctx)) >= w.gpa_at_least)) return false;
  if (w.ats && !(ctx.ats && w.ats.includes(ctx.ats))) return false;
  if (w.company && !(ctx.company && w.company.some((c) => normalize(c) === normalize(ctx.company!)))) return false;
  return true;
}

// Turn a profile value into what the control takes. null = no option fits.
// "2025-07-01" in the format the field asks for (MM/DD/YYYY, DD/MM/YYYY, YYYY-MM-DD, MM/DD/YY).
function formatDate(v: string, fmt: string): string {
  const m = v.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return v;
  const [, y, mo, d] = m;
  const sep = fmt.match(/[/.-]/)?.[0] ?? '/';
  const parts = fmt.split(/[/.-]/).map((p) => (p === 'YYYY' ? y! : p === 'YY' ? y!.slice(2) : p === 'MM' ? mo! : (d ?? '01'))); // a month-only date (a job's start) on a full-date box: the 1st
  return parts.join(sep);
}

// "United States" and "United States of America", "WA" and "Washington", phone numbers in any format.
function sameValue(want: string, have: string): boolean {
  if (normalize(want) === normalize(have)) return true;
  const dw = want.replace(/\D/g, ''), dh = have.replace(/\D/g, '');
  if (dw.length >= 7 && dh.length >= 7 && (dw.endsWith(dh) || dh.endsWith(dw))) return true;
  const code = (x: string) => x.match(/\+\s?(\d{1,4})\b/)?.[1];
  if (code(want) && code(want) === code(have)) return true; // "United States +1" and "+1" or "United States (+1)"
  // "B.S." and "Bachelors"; "M.S." and "Master of Science".
  const level = (d: string) => (/^b\.?\s?[a-z]{1,3}\.?$|bachelor/i.test(d.trim()) ? 'bachelor' : /^m\.?\s?[a-z]{1,3}\.?$|master/i.test(d.trim()) ? 'master' : /^ph\.?\s?d|doctor/i.test(d.trim()) ? 'doctor' : '');
  const generic = (d: string) => /^(bachelor|master|doctor)'?s?( degree)?$|^doctorate$/i.test(d.trim());
  if (level(want) && level(want) === level(have) && (generic(want) || generic(have))) return true; // B.A. and B.S. still differ
  // "Seattle, WA" and "Seattle, Washington, United States": same city, and each part I gave is in theirs.
  const [wc, ...wr] = want.split(',').map((x) => x.trim());
  const [hc, ...hr] = have.split(',').map((x) => x.trim());
  if (wr.length && normalize(wc!) === normalize(hc!) && wr.every((w) => hr.some((h) => sameValue(w, h)))) return true;
  return matchOption(want, [have]) !== null || aliasesOf(want).some((a) => normalize(a) === normalize(have));
}

// "1-3", "1 to 3 years", "Less than 1 year", "5+ years" → [low, high]; null when the option names no number.
function rangeOf(o: string): [number, number] | null {
  const t = normalize(o);
  let m: RegExpMatchArray | null;
  if (/^(none|no( prior)? experience|no experience yet)$/.test(t)) return [0, 0];
  if ((m = t.match(/\b(?:less than|under|fewer than)\s+(\d+)/))) return [0, Number(m[1]) - 0.01];
  if ((m = t.match(/(\d+)\s*(?:\+|or more|and above|plus)|\b(?:more than|over)\s+(\d+)/) ?? o.match(/(\d+)\s*\+/))) return [Number(m[1] ?? m[2]), 99];
  if ((m = t.match(/(\d+)\s*(?:-|to|–)\s*(\d+)/) ?? o.match(/(\d+)\s*[-–]\s*(\d+)/))) return [Number(m[1]), Number(m[2])];
  if ((m = t.match(/^(\d+)( years?)?$/))) return [Number(m[1]), Number(m[1])];
  return null;
}
// The option whose range overlaps mine most; a tie goes to the one holding my middle value.
function pickRange([lo, hi]: [number, number], options: string[]): string | null {
  const mid = (lo + hi) / 2;
  let best: { o: string; score: number } | null = null;
  for (const o of options) {
    const r = rangeOf(o);
    if (!r) continue;
    const overlap = Math.min(hi, r[1]) - Math.max(lo, r[0]);
    const score = overlap + (r[0] <= mid && mid <= r[1] ? 0.5 : 0);
    if ((overlap > 0 || score > 0) && (!best || score > best.score)) best = { o, score };
  }
  return best?.o ?? null;
}
const RANGE = /^(\d{1,2})\s*(?:-|to|–)\s*(\d{1,2})$/;

function present(v: Exclude<Value, null>, f: Field, sensitive: boolean): string | string[] | null {
  const range = typeof v === 'string' ? v.trim().match(RANGE) : null;
  if (range) {
    const r: [number, number] = [Number(range[1]), Number(range[2])];
    if (f.options?.length) return pickRange(r, f.options);
    if (f.type === 'number') return String(Math.round((r[0] + r[1]) / 2));
  }
  if (f.datePart && typeof v === 'string' && /^\d{4}(-\d{2}){0,2}$/.test(v)) {
    const [y, m, d] = v.split('-');
    const p = f.datePart === 'year' ? y : f.datePart === 'month' ? m : d;
    if (!p) return null;
    if (f.options?.length) {
      const n = Number(p);
      const month = f.datePart === 'month' ? MONTHS[n - 1] : undefined; // "may", for "May" or "May (05)"
      return f.options.find((o) => (/^\d+$/.test(o.trim()) && Number(o) === n) || (!!month && normalize(o).startsWith(month))) ?? null;
    }
    return String(Number(p)).padStart(f.datePart === 'year' ? 4 : 1, '0');
  }
  if (f.dateFormat && typeof v === 'string') return formatDate(v, f.dateFormat);
  if (f.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) return `${v}-01`; // a native date box needs a day
  if (f.options?.length) {
    if (Array.isArray(v)) {
      const picked = v.map((x) => matchOption(x, f.options!, { sensitive }));
      return picked.every((x) => x !== null) ? (picked as string[]) : null;
    }
    return matchOption(v, f.options, { sensitive });
  }
  if (v === 'decline') return null; // a decline needs a decline option to choose
  if (typeof v === 'boolean') return f.type === 'checkbox' ? (v ? 'checked' : 'unchecked') : v ? 'Yes' : 'No';
  return Array.isArray(v) ? v.join(', ') : String(v);
}

// Big job areas by the places in them. shortcut: a handful of US metros; others answer only when my city or the
// area is named outright, add a metro here when a form asks about one.
const METROS: [RegExp, RegExp][] = [
  [/\b(bay area|san francisco|silicon valley|sf)\b/, /\b(san francisco|oakland|berkeley|san jose|palo alto|mountain view|sunnyvale|santa clara|menlo park|redwood city|fremont|hayward|san mateo|cupertino|milpitas|south san francisco|emeryville|alameda|daly city|walnut creek|san leandro|foster city|burlingame|los altos|campbell|union city|newark|richmond|san bruno|belmont|san carlos|pleasanton|dublin|livermore)\b/],
  [/\b(new york|nyc)\b/, /\b(new york|nyc|brooklyn|queens|bronx|manhattan|staten island|jersey city|hoboken|newark)\b/],
  [/\b(los angeles|la area|southern california)\b/, /\b(los angeles|santa monica|pasadena|burbank|glendale|long beach|culver city|irvine|torrance|el segundo)\b/],
  [/\bseattle\b/, /\b(seattle|bellevue|redmond|kirkland|bothell|tacoma)\b/],
  [/\bboston\b/, /\b(boston|cambridge|somerville|waltham|brookline|newton|quincy)\b/],
];

// "Are you local to X?" from my saved city: yes or no only when it is clear, otherwise ask me.
function localTo(question: string, location: string): boolean | null {
  const q = normalize(question);
  const loc = normalize(location);
  if (!loc) return null;
  for (const [area, places] of METROS) if (area.test(q)) return places.test(loc);
  const city = normalize(location.split(',')[0] ?? '');
  return city && q.includes(city) ? true : null;
}

// "Experience with React?" Yes when every skill named is on my resume; anything else (years, a skill I don't
// list) is mine to answer: a skill missing from my resume isn't proof I lack it.
// My resume skills in one spelling each, plus the short forms they answer for.
function mySkills(skills: Record<string, string[]>): Set<string> {
  return new Set(Object.values(skills).flat().flatMap((k) => {
    const c = skillKey(k);
    // "YOLOv11" also answers "YOLO"; "RNA-seq data analysis" also answers "RNA-seq".
    return [c, c.replace(/ ?v?\d+(\.\d+)?$/, ''), c.replace(/ (data analysis|analysis|programming|development)$/, '')];
  }));
}

function hasSkills(question: string, skills: Record<string, string[]>): true | null {
  const q = normalize(question);
  const mine = mySkills(skills);
  if (/\b\d+\+? (years?|yrs)\b/.test(q)) return null;
  const known = (x: string) => mine.has(skillKey(x));
  // Examples given ("tools (e.g., Python, R, MATLAB)", "such as", "any of the following"): one of them is enough.
  const eg = /\((?:e\.?g\.?|for example|such as|like|including)[,:]?\s*([^)]+)\)/i.exec(question)?.[1]
    ?? /\b(?:such as|e\.g\.|including|for example|any of the following:?)\s*([^?;]+)/i.exec(question)?.[1];
  if (eg) return eg.split(/,|\bor\b|\band\b|\//i).map((x) => x.replace(/\betc\.?/i, '').trim()).filter(Boolean).some(known) ? true : null;
  const named = /\b(?:with|using|in)\s+(.+?)\s*\??$/i.exec(question)?.[1]?.replace(/\b(the|a|an|any|of them|such as|like|frameworks?|languages?|tools?)\b/g, ' ');
  if (!named) return null;
  const parts = named.split(/\s*(?:,|\band\b|\bor\b|\/)\s*/).map((x) => x.trim()).filter(Boolean);
  return parts.length && parts.every(known) ? true : null;
}
const SKILL_ALIAS: Record<string, string> = {
  ml: 'machine learning', ai: 'artificial intelligence', 'generative adversarial network': 'gan', 'generative adversarial networks': 'gan',
  nlp: 'natural language processing', cv: 'computer vision', dl: 'deep learning',
};
// One spelling per skill: "ReactJS" and "React", "GANs" and "GAN", "ML" and "Machine Learning".
function skillKey(raw: string): string {
  // C++ and C# aren't C once punctuation goes.
  let k = normalize(raw.replace(/c\+\+/gi, 'cplusplus').replace(/([cf])#/gi, '$1sharp').replace(/\.net\b/gi, 'dotnet'));
  k = SKILL_ALIAS[k] ?? k;
  k = k.replace(/ ?js$/, '');
  return k.split(' ').map((w) => (w.length > 3 && /[^siu]s$/.test(w) ? w.slice(0, -1) : w)).join(' ');
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Month-years and years named in a question, as [first, last] YYYY-MM of each.
function datesIn(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of text.toLowerCase().matchAll(/\b(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)?(20\d\d)\b/g)) {
    const mo = m[1] ? String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0') : null;
    out.push(mo ? [`${m[2]}-${mo}`, `${m[2]}-${mo}`] : [`${m[2]}-01`, `${m[2]}-12`]);
  }
  return out;
}
// Start: can I start by the date asked? Graduation: is mine in the month, year or range asked? null: can't tell.
function dateFits(field: string, mine: string, question: string): boolean | null {
  const ym = /^(\d{4})-(\d{2})/.exec(mine)?.[0];
  const asked = datesIn(question);
  if (!ym || !asked.length || asked.length > 2) return null;
  if (field === 'earliest_start') return asked.length === 1 ? ym <= asked[0]![1] : null;
  const [from, to] = [asked[0]![0], asked.at(-1)![1]];
  return ym >= from && ym <= to;
}

// Hard rule 5, second exception (2026-12-31): a required acknowledgment whose only answer accepts it.
// Never a signature, a "true and complete" certification, or an opt-in (texts, marketing).
const ACK = /\b(acknowledge?d?|accept(ed)?|agree[ds]?|understand|have read|certify|attest|i do|yes)\b/i;
const NOT_ACK = /\b(not|don'?t|decline|disagree|reject|consent|opt|texts?|sms|marketing|newsletter|sign\w*|e-?sign\w*)\b/i;
// Required terms and conditions are accepted too, at my request (2026-12-31): "consent to the terms" reads as accepting them.
const terms = (s: string) => s.replace(/\bconsent to (the |these |our )?(terms|t ?& ?cs?)\b/gi, 'accept the terms');
function acknowledgment(field: Field): string | null {
  const f = { ...field, label: terms(field.label), options: field.options?.map(terms) };
  if (NOT_ACK.test(f.label.replace(/\backnowledge?ments?\b/gi, '')) && !/^(arbitration|gdpr|privacy)\b/i.test(f.label.trim())) return null;
  if (!/acknowledg|arbitration|gdpr|privacy|have read|i understand|i certify|i attest|i (agree|accept)|you agree|terms (and|of) (conditions|service|use)|true and (complete|correct|accurate)/i.test(f.label)) return null;
  if (f.type === 'checkbox' && !f.options?.length) return ACK.test(f.label) ? 'checked' : null;
  if (!['radio', 'checkbox', 'select', 'combobox'].includes(f.type)) return null;
  const real = (f.options ?? []).map((o, i) => ({ o, i })).filter(({ o }) => o.trim() && !/^(select|choose|please select)\b/i.test(o.trim()));
  const only = real.length === 1 ? real[0]! : null;
  return only && ACK.test(only.o) && !NOT_ACK.test(only.o) ? field.options![only.i]! : null; // the page's own wording
}

const stateCase = (s: string) => (s.length === 2 ? s.toUpperCase() : s.replace(/\b\w/g, (c) => c.toUpperCase()));
// "Cupertino, CA", "Cupertino, California", "Cupertino, California, United States"; none without a city and state.
function places({ profile }: ResolveCtx): string[] {
  const { city, state, country } = profile.contact.address;
  if (!city || !state) return [];
  const both = [state, ...aliasesOf(normalize(state)).map(stateCase).filter((s) => s.length === 2 || s.length > 3)].map((s) => `${city}, ${s}`);
  const long = both.reduce((a, b) => (b.length > a.length ? b : a));
  return [...new Set([...both, ...(country ? [`${long}, ${country}`] : [])])];
}
const fill = (value: string | string[], m: FieldMatch, review = false, alternatives?: string[]): Decision => ({ kind: 'fill', value, review, evidence: m.evidence, ...(alternatives?.length ? { alternatives } : {}) });

const LISTS = new Set(['select', 'combobox', 'typeahead', 'radio']);

// Free text and uploads count as optional unless the page marks them required.
const FREE_TEXT = new Set(['text', 'textarea', 'richtext', 'file']);

// Optional free-text boxes (Twitter, "Additional information", "If other…") I have no answer for are
// skipped quietly. Unmarked ones count as optional: if the site does require one, its own error pauses the run.
export function resolve(f: Field, m: FieldMatch | null, ctx: ResolveCtx): Decision {
  const d = decide(f, m, ctx);
  const optionalText = FREE_TEXT.has(f.type) && f.required !== 'yes';
  // Kept: fills, pauses (signatures, IDs), the site's own values, my rules, and suggestions from my saved answers.
  const keep =
    d.kind === 'fill' || (d.kind === 'needs_user' && d.pause && d.pause !== 'missing_required') ||
    /^(Already|Prefilled|Rule)/.test(d.reason ?? '') || (d.kind === 'ask' && !d.reason.startsWith('Unfamiliar site'));
  return optionalText && !keep ? { kind: 'skip', reason: 'Optional: skipped' } : d;
}

const ONLY_REQUIRED = new Set(['exp_location', 'highest_completed']); // highest level: my high-school diploma reads oddly when optional
// Name and today's date: the CC-305 disability form and sign-off boxes ask for them, often unmarked.
// The whole education section, at my request (2026-12-31): school, degree, major and dates even when optional.
const ALWAYS = new Set(['school', 'degree', 'major', 'edu_start', 'edu_end', 'exp_description', 'exp_current', 'full_name', 'todays_date', 'full_time_ok', 'thesis_required', 'work_in_office', 'resume_file']); // filled even when optional (most sites never mark the resume required)

// A job's bullets as a list, cut at a whole bullet to fit the box. A one-line box drops line breaks: a space there.
function bulletsFit(bullets: string[], max: number | undefined, sep: string): string {
  const lines = bullets.map((b) => `• ${b.replace(GLYPH, '').trim()}`);
  if (!max) return lines.join(sep);
  const out: string[] = [];
  for (const l of lines) if ([...out, l].join(sep).length <= max) out.push(l); else break;
  return out.join(sep) || lines[0]!.slice(0, max);
}

function decide(f: Field, m: FieldMatch | null, ctx: ResolveCtx): Decision {
  const required = f.required !== 'no'; // unknown counts as required, except for demographics below
  // Something I answered myself (after a pause) or the site filled: kept, never changed, no longer waiting on me.
  // Left-to-me fields are flagged so I see them at review.
  if (hasValue(f.currentValue) && (!m || m.confidence < 0.6 || sensitivityOf(m.field) === 'left_to_you'))
    return { kind: 'skip', reason: 'Already has a value', flag: !!m && sensitivityOf(m.field) === 'left_to_you' };
  if (!m || m.confidence < 0.6)
    return required ? { kind: 'needs_user', reason: 'No confident match', pause: 'missing_required' } : { kind: 'skip', reason: 'No confident match', flag: true };

  const sens = sensitivityOf(m.field);
  if (m.field === 'attestation' && f.required === 'yes') {
    const ack = acknowledgment(f);
    if (ack) return fill(ack, { ...m, evidence: 'Required acknowledgment: its only answer is to accept it. Read it before you submit' }, true);
  }
  if (sens === 'left_to_you') return { kind: 'needs_user', reason: `${FIELD_BY_ID.get(m.field)!.label}: left to you`, pause: PAUSE[m.field] };
  if (NEVER_ANSWER.has(m.field)) return { kind: 'needs_user', reason: `${FIELD_BY_ID.get(m.field)!.label}: never answered automatically` };
  if (hasValue(f.currentValue) && !pickRule(ruleKey(m.field), ctx)?.rule.overwrite) {
    // The site's own value is kept (a resume parse, say); a mismatch with my profile is flagged, never fixed.
    if (sens === 'none') {
      const mine = pickRule(ruleKey(m.field), ctx)?.rule.value ?? valueOf(m, f, ctx);
      const shown = blank(mine) ? null : present(mine!, f, false);
      const want = Array.isArray(shown) ? shown.join(', ') : shown;
      const have = [f.currentValue].flat().join(', ');
      if (want && typeof mine !== 'boolean' && !sameValue(want, have))
        return { kind: 'skip', flag: true, reason: `Prefilled by the site as “${have}”; your profile says “${want}”. Kept: check it.` };
    }
    return { kind: 'skip', reason: 'Already has a value' };
  }
  if (sens === 'demographic') return demographic(f, m, ctx);

  if (m.field === 'worked_here_before' && ctx.company) {
    const co = normalize(ctx.company);
    const known = [...ctx.resume.experience.map((j) => j.company), ...ctx.resume.education.map((e) => e.school)];
    if (known.some((k) => k && normalize(k) === co)) return { kind: 'ask', reason: `${ctx.company} is on your resume` };
  }

  const picked = pickRule(ruleKey(m.field), ctx);
  // My standing choices, unless a rule of mine names the field: past jobs' locations and degree dates only when
  // required; a job's role description always.
  const builtIn: Policy | undefined = ONLY_REQUIRED.has(m.field) ? 'required_only' : ALWAYS.has(m.field) ? 'always' : undefined;
  const policy: Policy = picked?.rule.policy ?? builtIn ?? ctx.profile.rules.default;
  if (policy === 'never') return { kind: 'skip', reason: 'Rule: never fill', flag: true };
  if (policy === 'required_only' && !required) return { kind: 'skip', reason: 'Optional, and the rule is required only' };
  if (!picked && ONLY_REQUIRED.has(m.field) && f.required !== 'yes') return { kind: 'skip', reason: 'Optional: skipped' }; // marked required, not just unclear

  let v: Value = picked?.rule.value ?? valueOf(m, f, ctx);
  // Nothing in my profile: my own answer from last time to this same question (never for sensitive ones).
  if (m.field === 'current_company' && f.required !== 'yes') return { kind: 'skip', reason: 'Current company: filled only when required' }; // my call, 2026-12-31
  if (blank(v) && sens === 'none' && m.field !== 'otp_code') {
    const before = ctx.saved?.find((s) => normalize(s.question) === normalize(f.label));
    if (before) v = renderAnswer(before.answer, { company: ctx.company, role: ctx.role });
  }
  // Only current employees have one: never asked of me (2026-12-31).
  if (m.field === 'employee_id') return { kind: 'skip', reason: 'Employee ID: for current employees only' };
  // A current job has no end date: the box is left empty (it hides once "I currently work here" is ticked), not asked.
  if (m.field === 'exp_end' && ctx.resume.experience[f.repeatIndex ?? 0]?.current) return { kind: 'skip', reason: 'Current job: no end date' };
  if (blank(v)) {
    const why = m.field === 'otp_code' ? 'No code for this site in your Gmail (last 10 minutes): type it yourself' : m.field === 'resume_file' ? 'No PDF is attached to this resume (Settings → Resumes)' : m.field === 'transcript_file' ? 'No transcript saved (Settings → Resumes)' : m.field === 'references_file' ? 'No references file saved (Settings → Resumes)' : 'No saved value';
    return required ? { kind: 'needs_user', reason: why, pause: 'missing_required' } : { kind: 'skip', reason: why };
  }
  // My resume goes in wherever it's asked for, on any site: a less certain box is uploaded and flagged for me to check.
  if (m.field === 'resume_file' && typeof v === 'string' && policy !== 'ask') return fill(v, m, m.confidence < 0.9);
  // "Available to start in May 2027?" / "Graduating in 2028?": my saved date against the one asked.
  if (typeof v === 'string' && (m.field === 'earliest_start' || m.field === 'graduation_date') && f.options && hasYesNo(f.options)) {
    const yes = dateFits(m.field, v, f.label);
    if (yes === null) return required ? { kind: 'needs_user', reason: 'Could not compare your date with the one asked', pause: 'missing_required' } : { kind: 'skip', reason: 'Could not compare dates' };
    v = yes;
  }
  if (typeof v === 'boolean' && m.negated) v = !v; // "work WITHOUT sponsorship?" answers the opposite
  // Major from a list: my first major in the list's own wording, else my fallbacks (Computer Science), in order.
  // Language level likewise: mine (Native), else Fluent.
  let alternatives: string[] | undefined;
  // How did you hear: my saved answer, else LinkedIn, else the company's careers site.
  const ORDERED: Record<string, (v: string) => string[]> = {
    major: (x) => [x.split('; ')[0]!, ...ctx.profile.education_extras.major_fallbacks],
    language_level: (x) => [x, 'Fluent'],
    // My answer, then my order (LinkedIn first), then the careers-site wordings sites use.
    how_did_you_hear: (x) => [x, ...ctx.profile.common_answers.how_did_you_hear_order, 'LinkedIn', 'LinkedIn Jobs'],
    // State lists that search as you type find "California" but not "CA" (or the other way round): both are tried.
    state: (x) => [x, ...aliasesOf(normalize(x)).map((a) => stateCase(a))],
    // Place lists word my city many ways (pickPlace); the city always goes with its state, so another state's is never picked.
    location: (x) => [x, ...places(ctx), ...ORDERED.state!(ctx.profile.contact.address.state), ctx.profile.contact.address.country],
    city: (x) => (x === ctx.profile.contact.address.city ? [...places(ctx), x].filter((p, _, all) => p !== x || all.length === 1) : [x]),
  };
  if (ORDERED[m.field] && typeof v === 'string' && LISTS.has(f.type)) {
    const tries = [...new Set(ORDERED[m.field]!(v).filter((x) => x.trim()))];
    // How did you hear: the company's website, then the company by name, then LinkedIn (pickHeard).
    const found = !f.options?.length ? undefined : m.field === 'how_did_you_hear' ? pickHeard(f.options, ctx.company ?? '', tries) : m.field === 'location' || m.field === 'city' ? (tries.map((t) => pickTypeahead(t, f.options!)).find(Boolean) ?? undefined) : tries.find((t) => matchOption(t, f.options!));
    v = found || tries[0]!;
    if (!f.options?.length) alternatives = tries.slice(1); // a list seen only while filling (Workday): tried there
  }
  if ((m.field === 'skills_select' || m.field === 'skill_experience') && Array.isArray(v) && policy !== 'ask') return fill(v, m); // already the site's exact options
  const shown = present(v!, f, sens !== 'none');
  const suggested = Array.isArray(shown) ? shown.join(', ') : (shown ?? String(v));

  if (policy === 'ask') return { kind: 'ask', suggested, reason: 'Rule: ask me' };
  // A similar saved question: a choice that is exactly one of the options fills, for me to check; typed text is a suggestion.
  if (m.source === 'fuzzy' && m.field.startsWith('saved:'))
    return f.options?.length && typeof shown === 'string' && f.options.includes(shown) && m.confidence >= 0.6 ? fill(shown, m, true) : { kind: 'ask', suggested, reason: m.evidence };
  if (m.confidence < 0.9 && sens !== 'none') return { kind: 'ask', suggested, reason: `Sensitive and not certain: ${m.evidence}` };
  if (shown === null) return { kind: 'needs_user', reason: 'No option matches your saved answer', pause: 'missing_required' };
  // Unknown sites (generic adapter): only near-certain matches fill; the rest are suggestions.
  if (ctx.ats === 'generic' && m.confidence < 0.9) return { kind: 'ask', suggested, reason: `Unfamiliar site, not certain: ${m.evidence}` };
  const assumed = sens === 'eligibility' && !m.country && !ctx.jobCountry; // answered from my only saved country
  return assumed ? fill(shown, { ...m, evidence: `${m.evidence}; the job's country wasn't found, so this assumes ${ctx.profile.eligibility[0]?.country}` }, true) : fill(shown, m, m.confidence < 0.9, alternatives);
}

// Today, on this computer's clock: date inputs and split date boxes (Workday) take ISO, a text box US order.
function today(iso: boolean): string {
  const d = new Date();
  const [y, m, day] = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')];
  return iso ? `${y}-${m}-${day}` : `${m}/${day}/${y}`;
}

function demographic(f: Field, m: FieldMatch, ctx: ResolveCtx): Decision {
  const named = pickRule(m.field, ctx);
  const group = pickRule('demographics', ctx);
  const isReq = f.required === 'yes';
  const profileValue = valueOf(m, f, ctx);

  if (named) {
    const { policy, value } = named.rule;
    if (policy === 'never') return { kind: 'skip', reason: `Rule: never fill ${m.field}`, flag: true };
    if (policy === 'ask') return { kind: 'ask', suggested: String(value ?? profileValue ?? ''), reason: 'Rule: ask me' };
    if (policy === 'required_only' && !isReq)
      return f.required === 'unknown' ? { kind: 'skip', reason: 'Demographic; required status unclear', flag: true } : { kind: 'skip', reason: 'Optional demographic question' };
    const v = value ?? profileValue;
    const shown = blank(v) ? null : present(v!, f, true);
    return shown === null ? { kind: 'ask', reason: 'No option matches your saved answer' } : fill(shown, m);
  }

  // My exact saved disability answer ("No"), required or not.
  if (m.field === 'disability_status' && ctx.profile.demographics.disability_answer.trim() && !isDecline(String(profileValue))) {
    const yn = String(profileValue).trim().toLowerCase();
    const shown = present(yn === 'no' ? false : yn === 'yes' ? true : profileValue!, f, true);
    return shown === null ? { kind: 'needs_user', reason: 'No option matches your saved disability answer', pause: 'missing_required' } : fill(shown, m);
  }
  // No rule names this field: optional is untouched, required declines, unclear is listed. `always` never applies here.
  if (group?.rule.policy === 'never') return { kind: 'skip', reason: 'Rule: never fill demographics', flag: true };
  if (group?.rule.policy === 'ask') return { kind: 'ask', reason: 'Rule: ask me' };
  if (f.required === 'no') return { kind: 'skip', reason: 'Optional demographic question: left untouched' };
  if (f.required === 'unknown') return { kind: 'skip', reason: 'Demographic; required status unclear', flag: true };
  // Pronouns: my saved ones, only when required, in whichever spelling the list uses (He/Him, he/him/his, He / Him).
  if (m.field === 'pronouns' && String(profileValue ?? '').trim()) {
    const want = String(profileValue).toLowerCase().match(/[a-z]+/g)!.slice(0, 2);
    if (!f.options?.length) return fill(String(profileValue), m);
    const hit = f.options.find((o) => { const t: string[] = o.toLowerCase().match(/[a-z]+/g) ?? []; return want.every((w) => t.includes(w)) && t[0] === want[0]; });
    if (hit) return fill(hit, m);
  }
  // Required: decline. A list that only shows its options once opened is declined there (the filler finds the option).
  if (!f.options?.length && LISTS.has(f.type)) return fill('decline', m);
  const declines = (f.options ?? []).filter(isDecline);
  // Veteran with no decline option: "I am not a protected veteran", which I told Landed is true (2026-12-31).
  const notVet = m.field === 'veteran_status' && !declines.length ? (f.options ?? []).filter((o) => /\bnot\b.*\bveteran\b|^no$/.test(normalize(o))) : [];
  if (notVet.length === 1) return fill(notVet[0]!, m);
  return declines.length ? fill(declines[0]!, m) : { kind: 'needs_user', reason: 'Required, and there is no decline option', pause: 'missing_required' };
}

// Whole-page checks: one link per value across website fields, and no publication URL outside a publications field.
// linksGiven persists across rescans of one page.
export function resolveForm(items: { field: Field; match: FieldMatch | null }[], ctx: ResolveCtx, linksGiven = new Set<string>()): Decision[] {
  const pubUrls = ctx.resume.publications.map((p) => p.url).filter(Boolean);
  const out = items.map(({ field, match: m }): Decision => {
    const d = resolve(field, m, ctx);
    if (d.kind !== 'fill' || !m) return d;
    const text = Array.isArray(d.value) ? d.value.join(' ') : d.value;
    if (m.field !== 'publications' && pubUrls.some((u) => text.includes(u)))
      return { kind: 'needs_user', reason: 'Would put a publication link in a non-publication field' };
    return d;
  });
  // One link, one box: the Website box claims my website first, then Portfolio, then "other link", whatever the page order.
  const RANK: Record<string, number> = { website: 0, portfolio: 1, other_link: 2 };
  const links = items.map((it, i) => i).filter((i) => out[i]!.kind === 'fill' && FIELD_BY_ID.get(items[i]!.match?.field ?? '')?.group === 'website');
  links.sort((a, b) => (RANK[items[a]!.match!.field] ?? 3) - (RANK[items[b]!.match!.field] ?? 3) || a - b);
  for (const i of links) {
    const d = out[i] as Extract<Decision, { kind: 'fill' }>;
    const text = Array.isArray(d.value) ? d.value.join(' ') : d.value;
    if (linksGiven.has(text)) out[i] = { kind: 'skip', reason: 'Link already given in another field' };
    else linksGiven.add(text);
  }
  return out;
}
