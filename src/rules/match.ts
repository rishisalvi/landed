import type { FieldDescriptor, FieldMatch } from '@/engine/types';
import type { CustomField } from '@/profile/schema';
import { FIELDS, FIELD_BY_ID, sensitivityOf } from './fields';
import { normalize, similarity } from './normalize';
import type { SavedAnswer } from './saved';

export interface MatchCtx {
  adapter?: FieldMatch | null; // the ATS adapter's own mapping wins
  custom?: CustomField[];
  saved?: SavedAnswer[];
}

type Input = Pick<FieldDescriptor, 'label' | 'section' | 'autocomplete'> & { options?: string[] };
type Section = 'reference' | 'experience' | 'education' | 'languages' | null;

const sectionOf = (s?: string): Section => {
  const n = normalize(s ?? '');
  if (/\b(reference|emergency|referr|recommend|next of kin)/.test(n)) return 'reference';
  if (/\b(experience|employment|work history|job history|employer)/.test(n)) return 'experience';
  if (/\b(education|academic|school|degree)/.test(n)) return 'education';
  if (/\blanguages?\b/.test(n)) return 'languages';
  return null;
};

// Section-only fields: "Start date" under Experience is the job start, not my availability.
const STRICT = new Set(['exp_company', 'exp_title', 'exp_location', 'exp_start', 'exp_end', 'exp_current', 'exp_description', 'edu_start', 'edu_end', 'language', 'language_fluent', 'language_level']);
const NOT_IN_SECTIONS = new Set(['earliest_start', 'location', 'city']);

const US = /\bin (the )?(united states|us|usa|u s|america)\b/;
const COUNTRIES: [RegExp, string][] = [
  [US, 'United States'],
  [/\bin canada\b/, 'Canada'],
  [/\bin (the )?(united kingdom|uk|britain|great britain)\b/, 'United Kingdom'],
];
const countryIn = (n: string) => COUNTRIES.find(([re]) => re.test(n))?.[1];

// The job's country, for eligibility questions that don't name one. Only when exactly one is evident.
const STATE_ABBR = /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b(?!,?\s*(Canada|Australia))/;
const STATE_NAME = /,\s*(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\b/;
export function jobCountryOf(job: { location?: string; description?: string; role?: string }): string | undefined {
  const found = (text: string) => {
    const hits = new Set<string>();
    if (STATE_ABBR.test(text) || STATE_NAME.test(text) || /\b(United States|USA|U\.S\.A?\.?)\b|\bUS\b/.test(text)) hits.add('United States');
    if (/\bCanada\b|,\s*(ON|BC|QC|AB)\b/.test(text)) hits.add('Canada');
    if (/\b(United Kingdom|UK|England|Scotland)\b/.test(text)) hits.add('United Kingdom');
    return hits;
  };
  for (const text of [job.location ?? '', `${job.role ?? ''} ${(job.description ?? '').slice(0, 4000)}`]) {
    const hits = found(text);
    if (hits.size === 1) return [...hits][0];
    if (hits.size > 1) return undefined;
  }
  return undefined;
}

// Confusable pairs get explicit code, not patterns: these answers are often opposites.
function classify(n: string): Omit<FieldMatch, 'source' | 'confidence'> | null {
  // Age first: "At least 18? (If not, you may need a work permit)" is about age, not authorization.
  for (const age of ['18', '21'] as const) {
    const word = age === '18' ? 'eighteen' : 'twenty one';
    if (new RegExp(String.raw`\b(under|younger than|below) (${age}|${word})\b`).test(n))
      return { field: `over_${age}`, negated: true, evidence: `asks if under ${age}` };
    if (new RegExp(String.raw`\b(at least|over|older than) (${age}|${word})\b|\b${age} (years )?(of age )?or older\b|\b(${age}|${word}) years (of age|old)\b`).test(n))
      return { field: `over_${age}`, evidence: `asks if ${age} or older` };
  }
  // "Will you require the support of CPT or OPT?": a student-visa work permit, not sponsorship.
  if (/\bcpt\b|\bopt\b(?! (in|out)\b)/.test(n) && /\b(require|need|support|use|using)\b/.test(n) && !/\bstem\b|\bcurrently (in|on) (a period of )?opt\b/.test(n)) return { field: 'needs_cpt_opt', evidence: 'CPT/OPT question' };
  // "Require employer support to obtain authorization" asks about sponsorship, not current authorization.
  const support = /\b(require|need)\b.*\b(employer|company|immigration|visa) support\b|\bimmigration support\b|\bsupport to (obtain|maintain|get)\b.*\b(authori[sz]ation|visa|work permit|status)\b/.test(n);
  if (support || /\bsponsor(ship|ed)?\b|\bh ?1 ?b\b|\bvisa (support|transfer)\b/.test(n)) {
    const negated = /\bwithout\b.*\bsponsor|\bnot (need|require)\b|\bno sponsorship\b/.test(n);
    const future = /\bfuture\b|\bat any (point|time)\b|\bgoing forward\b|\bwill you\b|\bnow or later\b/.test(n);
    const nowOnly = /\b(currently|right now|at this time|presently|today)\b|\bnow\b(?! or)/.test(n) && !future;
    return { field: nowOnly ? 'sponsorship_now' : 'sponsorship_now_or_future', negated, country: countryIn(n), evidence: 'sponsorship question' + (negated ? ', inverted wording' : '') };
  }
  if (/\b(authori[sz]ed|authori[sz]ation|eligible|eligibility|permitted|legally (able|allowed|entitled)|right) to (legally )?work\b|\bwork (authori[sz]ation|permit|eligibility)\b|\blegally (authori[sz]ed|eligible)\b/.test(n)) {
    const negated = /\bnot\b|\bunable\b/.test(n);
    return { field: 'authorized_to_work', negated, country: countryIn(n), evidence: 'work authorization question' + (negated ? ', inverted wording' : '') };
  }
  if (age18Generic.test(n)) return { field: 'over_18', evidence: 'asks about legal working age' };
  if (/\brace\b/.test(n)) return { field: 'race_ethnicity', evidence: 'mentions race' };
  if (/\bhispanic\b|\blatin[oax]\b/.test(n)) return { field: 'hispanic_latino', evidence: 'Hispanic or Latino, not race' };
  if (/\bethnic(ity)?\b/.test(n)) return { field: 'race_ethnicity', evidence: 'mentions ethnicity' };
  return null;
}
const age18Generic = /\blegal (working )?age\b/;

export const SENSITIVE_WORDS = /\b(sponsor|authori|visa|citizen|gender|sex|race|ethnic|hispanic|latin|veteran|disab|orientation|transgender|pronoun|criminal|convict|felony|salary|compensation|pay|age|birth|18|21|sign|signature|certify|attest|consent|agree|ssn|social security|password)/;

export function match(input: Input, ctx: MatchCtx = {}): FieldMatch | null {
  if (ctx.adapter) return ctx.adapter;
  const n = normalize(input.label);
  const section = sectionOf(input.section);
  const allowed = (id: string) => {
    const def = FIELD_BY_ID.get(id);
    if (!def) return true;
    if (section === 'reference') return def.scope === 'any'; // "Name" under References is not my name
    if (STRICT.has(id)) return def.scope === section;
    return !(section && NOT_IN_SECTIONS.has(id));
  };
  // Self-identification forms often ask just "Choose one"; the heading or the choices say what it is.
  if (/\b(check|select|choose) one\b|^(please )?(select|choose) (one|an option)\b/.test(n)) {
    const around = `${input.section ?? ''} ${input.options?.join(' ') ?? ''}`;
    if (/\bdisabilit/i.test(around)) return { field: 'disability_status', evidence: 'pick-one question about disability', confidence: 0.95, source: 'synonym' };
    if (/\bveteran/i.test(around)) return { field: 'veteran_status', evidence: 'pick-one question about veteran status', confidence: 0.95, source: 'synonym' };
  }

  // 1. autocomplete attribute (last token, e.g. "section-a shipping given-name")
  const ac = input.autocomplete?.trim().split(/\s+/).at(-1);
  if (ac && ac !== 'on' && ac !== 'off') {
    const def = FIELDS.find((d) => d.autocomplete?.includes(ac));
    if (def && allowed(def.id)) return { field: def.id, confidence: 0.95, source: 'autocomplete', evidence: `autocomplete="${ac}"` };
  }
  if (!n) return null;

  // 2. my own custom fields, exact wording
  for (const c of ctx.custom ?? []) {
    if ([c.label, ...c.synonyms].some((s) => normalize(s) === n))
      return { field: `custom:${c.key}`, confidence: 0.95, source: 'synonym', evidence: `custom field “${c.label}”` };
  }

  // 3. canonical fields: explicit classifiers, then patterns
  const special = classify(n);
  if (special) return allowed(special.field) ? { ...special, confidence: 0.95, source: 'synonym' } : null;

  const hits = FIELDS.flatMap((d) => {
    if (!allowed(d.id)) return [];
    const m = d.patterns.map((re) => n.match(re)).find(Boolean);
    return m ? [{ id: d.id, full: m[0].length === n.length, pattern: m[0] }] : [];
  });
  const preferred = hits.filter((h) => FIELD_BY_ID.get(h.id)!.scope === section);
  const wide = preferred.length ? preferred : hits;
  // "Do you consent to texts…" also reads as a generic consent; the texts question is the specific one.
  // The more specific reading wins: SMS consent over a generic attestation, "GPA of 3.0 or higher?" over my GPA.
  const narrower: Record<string, string> = { sms_consent: 'attestation', gpa_at_least: 'gpa' };
  const pool = wide.filter((h) => !wide.some((o) => narrower[o.id] === h.id));
  const full = pool.filter((h) => h.full);
  const pick = pool.length === 1 ? pool[0] : full.length === 1 ? full[0] : null;
  if (pick) return { field: pick.id, confidence: pick.full ? 0.95 : 0.9, source: 'synonym', evidence: `label matches “${pick.pattern}”` };
  if (pool.length > 1) return null; // two plausible readings: ask rather than guess

  // 4. saved answers, exact question
  const saved = ctx.saved ?? [];
  const exact = saved.find((s) => normalize(s.question) === n);
  if (exact) return { field: `saved:${exact.id}`, confidence: 0.95, source: 'saved', evidence: 'saved answer, same question' };

  // 5. fuzzy: custom fields may fill with review; saved answers are only ever suggestions (decided in resolve)
  if (SENSITIVE_WORDS.test(n)) return null; // never fuzzy on eligibility, legal or demographic wording
  let best: FieldMatch | null = null;
  const consider = (field: string, text: string, what: string) => {
    const sim = similarity(text, input.label);
    if (sim >= 0.6 && (!best || sim * 0.85 > best.confidence))
      best = { field, confidence: Math.round(sim * 0.85 * 100) / 100, source: 'fuzzy', evidence: `similar to ${what} “${text}”` };
  };
  for (const c of ctx.custom ?? []) for (const s of [c.label, ...c.synonyms]) consider(`custom:${c.key}`, s, 'custom field');
  for (const s of saved) consider(`saved:${s.id}`, s.question, 'saved question');
  return best;
}

export const isSensitive = (m: FieldMatch | null) => !!m && sensitivityOf(m.field) !== 'none';
