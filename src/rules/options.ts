import { normalize } from './normalize';

// Map my value to the page's wording. Returns the option text, or null when nothing fits confidently.

const DECLINE = [
  'decline', 'decline to self identify', 'decline to identify', 'decline to answer', 'decline to state', 'decline to disclose',
  'i dont wish to answer', 'i do not wish to answer', 'i dont want to answer', 'i do not want to answer',
  'prefer not to say', 'prefer not to answer', 'i prefer not to answer', 'i prefer not to say', 'prefer not to disclose',
  'i choose not to disclose', 'choose not to disclose', 'i choose not to answer', 'not wish to self identify',
  'i do not wish to self identify', 'i dont wish to self identify', 'i do not wish to provide this information',
  'not specified', 'not declared', 'not disclosed', 'undeclared', 'unspecified', 'no answer',
];
// "No", "Other" and "I am not a veteran" are answers, not declines.
export const isDecline = (option: string) => {
  const n = normalize(option);
  return DECLINE.some((d) => n === d || n.startsWith(d + ' ')) ||
    // "Do not wish to declare", "I prefer not to self-identify", "Choose not to specify": a refusal to say, not an answer.
    /^(i )?(would )?(do not|dont|prefer not to|decline to|choose not to|rather not|not wish to)( wish to| want to| to)? (declare|disclose|answer|say|self identify|identify|state|provide|specify|respond)\b/.test(n);
};

const YES = ['yes', 'y', 'true', 'i am', 'i do', 'i have', 'i will', 'correct'];
const NO = ['no', 'n', 'false', 'i am not', 'i do not', 'i dont', 'i have not', 'i will not', 'i wont'];
const leads = (n: string, words: string[]) => words.some((w) => n === w || n.startsWith(w + ' '));
// Negatives first: "I am not a veteran" starts with "I am".
export const hasYesNo = (options: string[]) => options.some((o) => polarity(o) !== null);
const polarity = (o: string) => (leads(normalize(o), NO) ? false : leads(normalize(o), YES) ? true : null);

const ALIASES: string[][] = [
  ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'],
  ['united kingdom', 'uk', 'great britain', 'britain', 'england'],
  ['canada', 'ca'],
  ['high school diploma', 'high school', 'high school diploma ged', 'high school diploma or ged', 'high school or ged', 'high school ged', 'high school or equivalent', 'high school diploma or equivalent', 'high school graduate', 'ged', 'secondary school'],
  ['native or bilingual', 'native', 'native bilingual', 'native speaker', 'native or bilingual proficiency', 'bilingual', 'mother tongue', 'first language'],
  ['company website', 'corporate website', 'company careers site', 'company career site', 'corporate careers site', 'careers site', 'career site', 'careers website', 'careers page', 'company careers page', 'company site', 'corporate site', 'employer website', 'company webpage'],
  ['mobile', 'mobile phone', 'cell', 'cell phone', 'cellular', 'home cellular', 'personal cell', 'mobile cell', 'personal mobile', 'mobile personal', 'personal mobile phone', 'personal cell phone', 'smartphone', 'smart phone', 'mobile cellular', 'cellular phone', 'cell phone number', 'mobile number', 'mobile phone number', 'cellphone'],
  ['remote', 'fully remote', 'work from home'],
  ['onsite', 'on site', 'in office', 'in person'],
];
const US_STATES: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut', de: 'delaware',
  dc: 'district of columbia', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
  ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan', mn: 'minnesota',
  ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
  nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon',
  pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah',
  vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};
for (const [abbr, name] of Object.entries(US_STATES)) ALIASES.push([name, abbr]);

// Every list the word is in: "ca" is both Canada and California, and the caller's other parts decide.
export const aliasesOf = (n: string) => {
  const all = ALIASES.filter((a) => a.includes(n)).flat();
  return all.length ? [...new Set(all)] : [n];
};

// "+1" in "United States +1" or "United States (+1)". normalize() drops the "+", so read the raw text.
const codeOf = (s: string) => s.match(/\+\s?(\d{1,4})\b/)?.[1] ?? null;
const withoutCode = (s: string) => normalize(s.replace(/\(?\+\s?\d{1,4}\)?/g, ' '));

// Degree wording: "B.S.", "BS", "Bachelor of Science", "Bachelor's Degree", "Bachelors".
function degree(s: string): { level: string; field: string } | null {
  const n = normalize(s.replace(/\./g, ''));
  const abbr = n.match(/^(b|m)(s|a|eng|e|ba|fa|sc)$/);
  if (abbr) return { level: abbr[1] === 'b' ? 'bachelor' : 'master', field: abbr[2]!.startsWith('s') || abbr[2] === 'sc' ? 'science' : abbr[2]!.startsWith('e') ? 'engineering' : abbr[2] === 'ba' ? 'business' : abbr[2] === 'fa' ? 'fine arts' : 'arts' };
  if (/^(phd|ph d|doctorate)\b/.test(n)) return { level: 'doctor', field: '' };
  const m = n.match(/^(bachelor|master|doctor|associate)s?( degree)?( of ([a-z ]+?))?( degree)?$/);
  return m ? { level: m[1]!, field: m[4] ?? '' } : null;
}

// Same words, ignoring "&"/"and", "of"/"the", plurals and order: "EE & Computer Sciences" = "EE and Computer Science".
const UC = /^uc\s+(.+)$/;
function canonical(s: string): string {
  let n = normalize(s.replace(/&/g, ' and '));
  const uc = n.match(UC);
  if (uc) n = `university california ${uc[1]}`;
  return n.split(' ').filter((w) => !['and', 'of', 'the', 'at'].includes(w)).map((w) => w.replace(/(?<=[a-z]{3})s$/, '')).sort().join(' ');
}

// "3 years" fits "2-4 years", "3+ years", "less than 5 years".
function inRange(value: number, option: string): boolean {
  const n = normalize(option);
  let m = n.match(/^(\d+) (?:to )?(\d+)\b/);
  if (m) return value >= Number(m[1]) && value <= Number(m[2]);
  m = n.match(/^(\d+) (?:plus|or more)\b/) ?? option.match(/^(\d+)\s*\+/);
  if (m) return value >= Number(m[1]);
  m = n.match(/^(?:less than|under|fewer than) (\d+)\b/);
  if (m) return value < Number(m[1]);
  return false;
}

export function matchOption(value: string | boolean | number, options: string[], opts: { sensitive?: boolean } = {}): string | null {
  const real = options.filter((o) => normalize(o) !== '' && !/^(select|choose|please select)\b/i.test(o.trim()));
  const one = (xs: string[]) => (xs.length === 1 ? xs[0]! : null);

  if (value === 'decline') return real.find(isDecline) ?? null; // any "prefer not to say" will do
  if (typeof value === 'boolean') return one(real.filter((o) => !isDecline(o) && polarity(o) === value)); // "I do not want to answer" isn't a No
  if (typeof value === 'number') return opts.sensitive ? null : one(real.filter((o) => inRange(value, o)));

  const v = normalize(value);
  const exact = real.filter((o) => normalize(o) === v);
  if (exact.length) return one(exact);
  const alias = aliasesOf(v);
  const viaAlias = real.filter((o) => alias.includes(normalize(o)));
  if (viaAlias.length) return one(viaAlias);
  // Combined options ("US Citizen / Permanent Resident", "F-1 OPT / STEM OPT"): my value is one of the parts.
  const viaPart = real.filter((o) => o.split(/\s*\/\s*|\s+or\s+|\s*[()]\s*/i).some((p) => alias.includes(normalize(p))));
  if (viaPart.length) return one(viaPart);

  // Country with a phone code. A bare "+1" is shared by many countries, so only a single hit counts.
  const code = codeOf(value);
  const name = withoutCode(value);
  if (code) {
    const sameCode = real.filter((o) => codeOf(o) === code);
    const named = name ? sameCode.filter((o) => aliasesOf(name).includes(withoutCode(o))) : [];
    if (named.length) return one(named);
    if (sameCode.every((o) => withoutCode(o) === '')) return one(sameCode); // a list of bare codes
    return null;
  }
  const noCode = real.filter((o) => codeOf(o) && aliasesOf(v).includes(withoutCode(o)));
  if (noCode.length) return one(noCode);

  // "Yes" / "No" against "Yes, I am authorized…" / "No, I will not…".
  if (/^(yes|no)$/.test(v)) {
    const hits = real.filter((o) => polarity(o) === (v === 'yes'));
    if (hits.length) return one(hits);
  }

  const d = degree(value);
  if (d) {
    const same = real.filter((o) => degree(o)?.level === d.level);
    const exactField = same.filter((o) => degree(o)!.field === d.field);
    if (exactField.length) return one(exactField);
    const generic = same.filter((o) => degree(o)!.field === '');
    if (generic.length) return one(generic); // "Bachelor's Degree" fits any bachelor's; "Bachelor of Arts" never fits a B.S.
    if (!d.field && same.length) return one(same);
    // "Bachelor's (BA/BS)", "Bachelor's degree (in progress)", "BS/BA", "Undergraduate": the level, no one field of it.
    const level = real.filter((o) => {
      const n = normalize(o.replace(/\./g, ''));
      return !degree(o) && !/ (of|in) (?!progress)/.test(n) && (n.match(/^(bachelor|master|doctor|associate)/)?.[1] === d.level || (d.level === 'bachelor' && /^(ba bs|bs ba)\b|^undergraduate( degree| student)?$/.test(n)));
    });
    if (level.length) return one(level);
  }

  const c = canonical(value);
  const same = real.filter((o) => canonical(o) === c);
  if (same.length) return one(same);
  const years = v.match(/^(\d+(?:\.\d+)?) (years?|yrs?)$/);
  if (years && !opts.sensitive) return one(real.filter((o) => inRange(Number(years[1]), o)));
  // Never "Other" or the closest option for sensitive fields.
  return null;
}

// "City, State" (or a state alone) against the ways lists write a place: "Cupertino, CA 95014, USA", "US-CA-Cupertino",
// "CupertinoCA, USA" (two glued lines), "Cupertino, Santa Clara County, California". Any word left over is another
// place, so no match. undefined: my value isn't a US place.
function pickPlace(value: string, options: string[]): string | null | undefined {
  const [first = '', second] = value.split(',').map(normalize);
  const state = Object.entries(US_STATES).find((s) => s.includes(second ?? first));
  if (!state) return undefined;
  const city = second === undefined ? '' : first;
  const rank = (text: string): number | null => {
    let words = ` ${normalize(text)} `;
    const take = (w: string) => words !== (words = words.replace(` ${w} `, ' '));
    if (city && !take(city)) return null;
    const inState = [take(state[1]), take(state[0])].some(Boolean);
    for (const c of ['united states of america', 'united states', 'usa', 'us', 'u s a', 'u s']) take(c);
    if (!/^([a-z ]+ county)?( ?\d{5}( \d{4})?)?$/.test(words.trim())) return null;
    return inState ? (words.trim() ? 1 : 0) : city ? 2 : null;
  };
  const ranked = options.map((o) => ({ o, r: rank(o) ?? rank(o.replace(/([a-z])([A-Z])/g, '$1 $2')) }));
  const at = (r: number) => ranked.filter((x) => x.r === r).map((x) => x.o);
  const noState = at(2); // "Cupertino" alone: only if it is the one such option
  return at(0)[0] ?? at(1)[0] ?? (noState.length === 1 ? noState[0]! : null);
}

// Typeahead results ("Seattle, Washington, United States"): pick only a single confident match.
export function pickTypeahead(value: string, options: string[]): string | null {
  const direct = matchOption(value, options);
  if (direct) return direct;
  const place = pickPlace(value, options);
  if (place !== undefined) return place;
  // "UC Davis" against "University of California, Davis": compare without the comma.
  const joined = options.filter((o) => canonical(o.replace(/,/g, ' ')) === canonical(value));
  if (joined.length === 1) return joined[0]!;
  const [first = '', ...rest] = value.split(',').map(normalize);
  const parts = (o: string) => o.split(',').map(normalize);
  const hits = options.filter((o) => {
    const [head, ...tail] = parts(o);
    return head === first && rest.every((r) => aliasesOf(r).some((a) => tail.includes(a)));
  });
  return hits.length === 1 ? hits[0]! : null;
}

// "How did you hear about us?" from a list, my call (2026-12-31): the company's website first, then an option
// naming the company ("Acme Careers"), then LinkedIn, then my saved answers. null: none of them is there.
const WEBSITE = /\bweb ?sites?\b|\bcareers? (sites?|pages?|portal)\b|\bcorporatewebsites?\b|\bcareersites?\b|\bcompany (sites?|pages?)\b|\bcom\b/;
const NOT_OWN_SITE = /\b(job|jobs|other|third party|social|board|boards|linkedin|indeed|glassdoor|handshake|ziprecruiter|monster|dice|news|search engine|google)\b/;
const NOT_SOURCE = /\b(referr\w*|employee|recruiter|event|fair|agency|former|current)\b/;
const COMPANY_NOISE = new Set(['inc', 'llc', 'ltd', 'corp', 'corporation', 'company', 'co', 'the', 'group', 'holdings', 'technologies', 'labs']);
export function pickHeard(options: string[], company: string, fallbacks: string[]): string | null {
  const real = options.filter((o) => normalize(o) !== '' && !/^(select|choose|please select)\b/i.test(o.trim()));
  const ok = (o: string) => !NOT_SOURCE.test(normalize(o));
  const sites = real.filter((o) => WEBSITE.test(normalize(o)) && !NOT_OWN_SITE.test(normalize(o)) && ok(o));
  if (sites.length) return sites.find((o) => /\b(company|corporate|careers?)\b/.test(normalize(o))) ?? sites[0]!;
  const words = normalize(company).split(' ').filter((w) => w.length >= 3 && !COMPANY_NOISE.has(w));
  const named = real.filter((o) => ok(o) && words.some((w) => normalize(o).split(' ').includes(w)));
  if (named.length) return named[0]!;
  for (const f of ['LinkedIn', 'LinkedIn Jobs']) {
    const hit = matchOption(f, real);
    if (hit) return hit;
  }
  const linkedin = real.find((o) => /\blinked ?in\b/.test(normalize(o)) && ok(o));
  if (linkedin) return linkedin;
  for (const f of fallbacks) {
    const hit = matchOption(f, real);
    if (hit) return hit;
  }
  return null;
}
