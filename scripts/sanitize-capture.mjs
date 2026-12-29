// Turns a raw page capture into an offline, anonymous test fixture (the capture-fixture skill).
// Usage: node scripts/sanitize-capture.mjs <raw.html> <fixture.html>
// Reads your real profile.yaml (if present) only to find and replace your values; never prints them.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import YAML from 'yaml';

const args = process.argv.slice(2);
const EMPTY = args.includes('--empty'); // clear every answer, for an unfilled form
const [src, out] = args.filter((a) => !a.startsWith('--'));
if (!src || !out) {
  console.error('usage: node scripts/sanitize-capture.mjs <raw.html> <fixture.html> [--empty]');
  process.exit(1);
}
const persona = JSON.parse(readFileSync('fixtures/persona.json', 'utf8'));
const FAKE = {
  first: persona.first_name, last: persona.last_name, email: persona.email, phone: persona.phone,
  city: 'Seattle', state: 'Washington', stateAbbr: 'WA', postal: '98101', street: '100 Example St',
  linkedin: 'https://www.linkedin.com/in/jordan-rivera-example', github: persona.github, website: persona.website,
  company: ['Northwind Labs', 'Contoso Ltd', 'Fabrikam Inc', 'Tailspin Toys', 'Wingtip Co', 'Adventure Works'],
  title: 'Software Engineer', school: 'Lakeside University', major: 'Computer Science', text: 'Sample text written for this fixture.',
};

// What to look for: real values from profile.yaml, longest first so "Jane Doe" goes before "Jane".
const pairs = []; // [real, fake, category]
const longTexts = []; // bullets and descriptions, matched by any 5 words in a row
let phoneDigits = ''; // my number in any format: its 10 digits in order, any separators
const gpas = new Set(); // replaced only where a whole value is the GPA (CSS is full of numbers)
const add = (real, fake, cat) => {
  const r = String(real ?? '').trim();
  if (r.length >= 3 && !/^(yes|no|true|false|n\/a|none|present)$/i.test(r)) pairs.push([r, fake, cat]);
};
if (existsSync('profile.yaml')) {
  const p = YAML.parse(readFileSync('profile.yaml', 'utf8')) ?? {};
  const c = p.contact ?? {};
  const a = c.address ?? {};
  add(`${c.first_name} ${c.last_name}`, `${FAKE.first} ${FAKE.last}`, 'full name');
  add(c.first_name, FAKE.first, 'first name');
  add(c.last_name, FAKE.last, 'last name');
  add(c.preferred_name, 'Jordie', 'preferred name');
  add(c.email, FAKE.email, 'email');
  add(c.phone, FAKE.phone, 'phone');
  add(String(c.phone ?? '').replace(/\D/g, '').slice(-10), '5550100199', 'phone digits');
  phoneDigits = String(c.phone ?? '').replace(/\D/g, '').slice(-10);
  add(a.street, FAKE.street, 'street');
  add(a.postal_code, FAKE.postal, 'postal code');
  add(a.city, FAKE.city, 'city');
  const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
  const st = String(a.state ?? '').trim();
  const full = STATES[st.toUpperCase()] ?? (Object.values(STATES).find((n) => n.toLowerCase() === st.toLowerCase()));
  if (full && full !== 'Washington') add(full, 'Washington', 'state');
  for (const [k, v] of Object.entries(p.links ?? {})) {
    add(v, FAKE[k] ?? FAKE.website, `${k} link`);
    add(String(v ?? '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), String(FAKE[k] ?? FAKE.website).replace(/^https?:\/\/(www\.)?/, ''), `${k} link`);
  }
  const r = p.resume ?? {};
  (r.experience ?? []).forEach((e, i) => {
    add(e.company, FAKE.company[i % FAKE.company.length], 'employer');
    add(e.title, FAKE.title, 'job title');
    add(e.location, 'Seattle, WA', 'job location');
    (e.bullets ?? []).forEach((b) => (add(b, FAKE.text, 'resume bullet'), longTexts.push(b)));
  });
  (r.education ?? []).forEach((e) => {
    add(e.school, FAKE.school, 'school');
    (e.majors ?? []).forEach((m) => add(m, FAKE.major, 'major'));
  });
  (r.projects ?? []).forEach((x) => (add(x.name, 'Sample Project', 'project'), (x.bullets ?? []).forEach((b) => (add(b, FAKE.text, 'resume bullet'), longTexts.push(b)))));
  (r.publications ?? []).forEach((x) => add(x.citation, 'Rivera J. Sample paper. 2024.', 'publication'));
  (r.awards ?? []).forEach((x) => add(x, 'Sample Award', 'award'));
  (p.extra_facts ?? []).forEach((x) => add(typeof x === 'string' ? x : x?.text, FAKE.text, 'extra fact'));
  add(p.writing_style?.sample, FAKE.text, 'writing sample');
  add(p.compensation?.text_answer, '', 'salary answer');
  for (const g of [p.education_extras?.gpa, ...(r.education ?? []).map((e) => e.gpa)]) if (g) gpas.add(String(g).trim());
  (r.publications ?? []).forEach((x) => longTexts.push(x.citation ?? ''));
  (p.extra_facts ?? []).forEach((x) => longTexts.push(typeof x === 'string' ? x : (x?.text ?? '')));
}
const words = (t) => t.toLowerCase().replace(/[^a-z0-9%+ ]+/g, ' ').split(/\s+/).filter(Boolean);
const SHINGLES = new Set(longTexts.flatMap((t) => { const w = words(t); return w.length < 5 ? [] : w.slice(0, -4).map((_, i) => w.slice(i, i + 5).join(' ')); }));
const sharesShingle = (t) => { const w = words(t); for (let i = 0; i + 5 <= w.length; i++) if (SHINGLES.has(w.slice(i, i + 5).join(' '))) return true; return false; };
// Values overwritten by field on earlier pages (kept in the gitignored raw-captures folder, never committed).
const LEARNED = 'raw-captures/.learned.json';
const learned = existsSync(LEARNED) ? JSON.parse(readFileSync(LEARNED, 'utf8')) : [];
for (const [real, fake] of learned) add(real, fake, 'value seen on another page');
pairs.sort((x, y) => y[0].length - x[0].length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const counts = {};
function scrub(text) {
  if (gpas.has(text.trim())) return ((counts.GPA = (counts.GPA ?? 0) + 1), text.replace(text.trim(), '3.8'));
  let t = text;
  for (const [real, fake, cat] of pairs) {
    const re = new RegExp(esc(real), 'gi');
    t = t.replace(re, () => ((counts[cat] = (counts[cat] ?? 0) + 1), fake));
  }
  // Mine in other formats: reworded bullets, phone numbers, the state after the swapped city.
  if (sharesShingle(t)) return ((counts['resume text (reworded)'] = (counts['resume text (reworded)'] ?? 0) + 1), FAKE.text);
  t = t.replace(/(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g, (m) => (/555/.test(m) ? m : ((counts['phone (other format)'] = (counts['phone (other format)'] ?? 0) + 1), FAKE.phone)));
  if (phoneDigits.length === 10) t = t.replace(new RegExp(phoneDigits.split('').join('[^\\d]{0,3}'), 'g'), () => ((counts['phone (other format)'] = (counts['phone (other format)'] ?? 0) + 1), '555 010 0199'));
  t = t.replace(/\bSeattle, (?!WA\b)[A-Z]{2}\b/g, () => ((counts['state'] = (counts['state'] ?? 0) + 1), 'Seattle, WA'));
  t = t.replace(/\bSeattle, (?!Washington\b|WA\b)[A-Z][a-z]+(?: [A-Z][a-z]+)?/g, () => ((counts['state'] = (counts['state'] ?? 0) + 1), 'Seattle, Washington'));
  // Anyone else's details, and mine in formats profile.yaml doesn't have.
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => (/example\.(com|org)$/.test(m) ? m : ((counts['other email'] = (counts['other email'] ?? 0) + 1), FAKE.email)));
  return t;
}

const html = readFileSync(src, 'utf8');
const dom = new JSDOM(html);
const doc = dom.window.document;
const removed = {};
const drop = (sel, why) => doc.querySelectorAll(sel).forEach((e) => ((removed[why] = (removed[why] ?? 0) + 1), e.remove()));

drop('script, noscript', 'scripts');
drop('link, base, object, embed, source, track, video, audio', 'external resources');
drop('meta:not([charset]):not([name=viewport])', 'meta tags (tokens, tracking)');
// Frames: keep reCAPTCHA's shape (its offscreen badge and hidden challenge are part of the page), drop the rest.
doc.querySelectorAll('iframe').forEach((f) => {
  const s = f.getAttribute('src') ?? '';
  if (/recaptcha|hcaptcha|turnstile/i.test(s) || /captcha/i.test(f.title)) {
    const keep = /[?&]size=invisible\b/.test(s) ? 'about:blank#size=invisible' : 'about:blank';
    for (const a of [...f.attributes]) if (!['title', 'width', 'height', 'style', 'role'].includes(a.name)) f.removeAttribute(a.name);
    f.setAttribute('src', keep);
    removed['captcha frames neutralized'] = (removed['captcha frames neutralized'] ?? 0) + 1;
  } else {
    removed['other iframes'] = (removed['other iframes'] ?? 0) + 1;
    f.remove();
  }
});
doc.querySelectorAll('style').forEach((s) => (s.textContent = s.textContent.replace(/@import[^;]+;/g, '').replace(/url\((?!["']?data:)[^)]*\)/g, 'none')));

const TOKENISH = /^[A-Za-z0-9_\-+/=.]{24,}$/;
const KEEP_DATA = /^data-(automation-id|automation-label|testid|test-id|qa|field|ui|uxi-.*|input-type|value|state|style|placement)$/;
for (const el of doc.querySelectorAll('*')) {
  for (const a of [...el.attributes]) {
    const n = a.name.toLowerCase();
    if (n.startsWith('on') || ['nonce', 'integrity', 'srcset', 'ping', 'formaction', 'crossorigin', 'referrerpolicy'].includes(n)) el.removeAttribute(a.name);
    else if (n === 'style') el.setAttribute('style', a.value.replace(/url\((?!["']?data:)[^)]*\)/g, 'none'));
    else if (n.startsWith('data-') && !KEEP_DATA.test(n) && TOKENISH.test(a.value)) el.setAttribute(a.name, '');
    else if (n === 'src' && el.tagName !== 'IFRAME' && !a.value.startsWith('data:')) el.removeAttribute('src');
    else if (n === 'href' && /^(https?:)?\/\//i.test(a.value)) el.setAttribute('href', '#');
  }
  if (el instanceof dom.window.HTMLFormElement) {
    el.setAttribute('action', '/submitted');
    el.setAttribute('method', 'post');
  }
  if (el instanceof dom.window.HTMLInputElement && el.type === 'hidden' && el.value) {
    removed['hidden values'] = (removed['hidden values'] ?? 0) + 1;
    el.setAttribute('value', '');
  }
}

// Personal fields, by what the field is rather than what it holds (Workday reformats and merges values).
const FIELD = [
  [/school|institution|university/i, FAKE.school, 'school field'],
  [/company|employer/i, null, 'employer field'],
  [/roledescription|description|summary|coverletter|cover_letter/i, FAKE.text, 'description field'],
  [/gradeaverage|gpa/i, '3.8', 'GPA field'],
  [/phone(?!.*(code|country|type|extension))/i, FAKE.phone, 'phone field'],
  [/legalname--firstname|first.?name/i, FAKE.first, 'first name field'],
  [/legalname--lastname|last.?name/i, FAKE.last, 'last name field'],
  [/addressline|street/i, FAKE.street, 'street field'],
  [/postal|zip/i, FAKE.postal, 'postal code field'],
];
let employer = 0;
for (const el of doc.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea')) {
  const key = [el.id, el.getAttribute('name'), el.getAttribute('data-automation-id')].filter(Boolean).join(' ');
  const v = el.tagName === 'TEXTAREA' ? el.textContent : el.getAttribute('value');
  if (!v?.trim()) continue;
  if (/pick date|mm\/dd/i.test(el.getAttribute('placeholder') ?? '') && /\d/.test(v)) { el.setAttribute('value', '06/01/2025'); counts['date field'] = (counts['date field'] ?? 0) + 1; continue; }
  const hit = FIELD.find(([re]) => re.test(key));
  if (!hit) continue;
  const fake = hit[1] ?? FAKE.company[employer++ % FAKE.company.length];
  if (el.tagName === 'TEXTAREA') el.textContent = fake;
  else el.setAttribute('value', fake);
  if (v.trim().length >= 4 && /[a-z]{2}/i.test(v) && hit[2] !== 'description field') learned.push([v.trim(), fake]);
  counts[hit[2]] = (counts[hit[2]] ?? 0) + 1;
}

// Personal data in attributes and text.
for (const el of doc.querySelectorAll('*')) for (const a of [...el.attributes]) if (a.value) el.setAttribute(a.name, scrub(a.value));
const walker = doc.createTreeWalker(doc.documentElement, dom.window.NodeFilter.SHOW_TEXT);
for (let n = walker.nextNode(); n; n = walker.nextNode()) n.nodeValue = scrub(n.nodeValue);
doc.title = scrub(doc.title);

if (EMPTY)
  for (const el of doc.querySelectorAll('input:not([type=hidden]), textarea')) {
    if (el.type === 'radio' || el.type === 'checkbox') el.removeAttribute('checked');
    else if (el.tagName === 'TEXTAREA') el.textContent = '';
    else el.removeAttribute('value');
  }
// SIMULATED: counts submits so tests can prove there were none (capture-fixture skill, step 5).
const counter = doc.createElement('script');
counter.textContent = "window.__submitCount = 0; document.addEventListener('submit', (e) => { window.__submitCount++; e.preventDefault(); }, true);";
doc.body.appendChild(counter);
const result = '<!doctype html>\n' + doc.documentElement.outerHTML;
// Leak check: none of the real values may survive.
const lower = result.toLowerCase();
const leaks = [...new Set(pairs.filter(([real]) => lower.includes(real.toLowerCase())).map(([, , cat]) => cat))];
if (phoneDigits.length === 10 && new RegExp(phoneDigits.split('').join('[^\\d]{0,3}')).test(result)) leaks.push('phone');
for (const v of doc.querySelectorAll('input, textarea')) if (gpas.has((v.getAttribute('value') ?? v.textContent ?? '').trim())) leaks.push('GPA');
if (sharesShingle(doc.body?.textContent ?? '') ) for (const n of [...doc.querySelectorAll('body *')].filter((e) => !e.children.length)) if (sharesShingle(n.textContent ?? '')) { leaks.push('resume text'); break; }
writeFileSync(out, result);
writeFileSync(LEARNED, JSON.stringify([...new Map(learned.map((x) => [x[0], x])).values()]));
console.log(JSON.stringify({ out, bytes: result.length, removed, replaced: counts, leaks }));
if (leaks.length) process.exit(2);
