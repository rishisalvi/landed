# AutoApply spec

## Goal

I open a job application and click **Fill application**. The extension fills each page using my profile and rules, continues through every step, and stops on the last screen. I review, fix, and submit it myself.

Better than Simplify's free tier in four ways: per-field control over what gets filled, full multi-step runs, Claude drafts for short answers, and all data kept on my machine.

**Not in scope:** submitting for me, mass-applying to job lists, solving CAPTCHAs, creating accounts, LinkedIn Easy Apply, Indeed Apply, publishing to the Chrome Web Store.

## 1. Profile

- Import a resume (PDF or DOCX). Extract text locally, then parse into the schema.
  - Default: local heuristic parsing, with a correction screen.
  - Optional button: "Parse with Claude". Show exactly what will be sent first.
- The resume is the source of truth for work history, role descriptions, education, skills and projects. Copy bullets verbatim.
- Everything else comes from `profile.yaml` (see `profile.example.yaml`) or the options page: contact, links, eligibility, availability, salary, demographics, extra facts.
- Import never silently overwrites. Show a diff and let me accept each change.
- Export and import the full profile as YAML. Exclude the API key.
- Support several resumes, each with a label, file, and optional matching keywords (for example "Data" and "Backend"). I can switch before a run.

## 2. Fill rules

Every canonical field (`gpa`, `phone`, `gender`, ...) has a policy:

| Policy | Behavior |
| :- | :- |
| `always` | Fill whenever found, including optional fields |
| `required_only` | Fill only if the form marks it required |
| `ask` | Pause in the side panel with the saved value suggested |
| `never` | Leave blank, even if required, and flag it |

Global default: `required_only` for unlisted fields.

Extras per rule:
- `value`: override the profile value
- `overwrite`: replace an existing value (default false)
- `when`: conditions, such as `gpa` only if at least 3.5, or only for a given ATS or company

Precedence, highest first: this run, company, ATS, field, global default.

The options page shows all rules in a searchable table. In the side panel, each field has a quick menu: "always fill this", "never fill this", "only this time".

### Demographic questions

Covers gender, race, ethnicity, veteran status, disability, sexual orientation, transgender status, pronouns and similar.

- Not required: leave completely untouched. Don't click, focus or open the control.
- Clearly required: choose the page's decline option ("Decline to self-identify", "I do not wish to answer").
- Required with no decline option: pause and ask me.
- Required status unclear: leave untouched and list it for review.
- A general `always` rule never applies here; only a rule naming the demographic field can.

### Website fields

Website and "other link" fields use `links.website`. Portfolio fields use `links.portfolio`, falling back to `links.website`. Never put publication URLs in them. If the form has several, fill one and leave the rest blank.

### Worked here before

If the company matches an employer or school on my resume, ask me, whatever the saved answer is.

## 3. Saved answers

- A bank of question and answer pairs. Match by normalized text first, then fuzzy match.
- Fuzzy matches are suggestions that I confirm. Never auto-fill a fuzzy match on an eligibility, legal or demographic question. "Are you authorized?" and "Do you need sponsorship?" look similar and have opposite answers.
- When I type an answer by hand, offer to save it. Allow tokens such as `{{company}}` and `{{role}}`.

## 4. Fill engine

For each page: `scan -> match -> resolve -> fill -> verify -> report -> advance`

1. **Scan**: find visible controls, including open shadow roots and iframes we have permission for. Produce a normalized `FieldDescriptor`: label, help text, type, options, required, section, current value, repeat-group index.
2. **Match**: map to a canonical field with a confidence score. Order: adapter mapping, `autocomplete` attribute, label synonyms, saved question, fuzzy.
3. **Resolve**: apply rules to get a value or a skip reason.
4. **Fill**: use the right strategy for the control.
5. **Verify**: re-read the control after the page settles. Success means the page holds the value and shows no validation error.
6. **Report**: filled, needs you, skipped (with reason), failed.
7. **Advance**: only if nothing blocking remains.

Confidence of 0.9 or more fills. 0.6 to 0.9 fills but is highlighted for review, except sensitive fields, which ask. Below 0.6 goes to "needs you".

**Controls:** text, textarea, number, native select, radio, checkbox, custom combobox, async typeahead (school, location), multi-select, single and split dates, phone with country code, file upload, rich text.

**Repeating sections:** add or reuse the right number of work and education entries, newest first. If the ATS already parsed my resume, reconcile with what is there instead of adding duplicates.

Auto-start (Settings → Rules, off by default): a run starts without a click on a page that is clearly an application (a resume upload with my name or email, or three of my details on a known job site; never a page with a password field), unless a run is already going or paused in that tab.

On-page card (Settings → Rules, on by default): on a page that is clearly an application, a small card in the bottom-right corner offers Autofill, shows what the run is doing, and pauses or carries on. It sits in a closed shadow root (never scanned, never a navigation candidate) and acts only on real clicks.

## 5. Navigation and stopping

Classify every candidate button as `next`, `submit`, `other` or `unknown`.

- Click only `next`.
- `submit` or `unknown` means stop.
- On a single-page form, fill it and stop. There is no next.
- "Continue" can still submit on some sites. Combine the text with the adapter's knowledge, step indicators, and whether a review page is known to follow.

Pause (with a reason and a **Resume** button) for: missing required answers, `ask` rules, validation errors after one retry, sign-in or account creation, CAPTCHA, signature or attestation, unknown navigation, or no page change within 15 seconds.

Run state survives page loads and service worker restarts. **Stop** works at any moment. Guard against loops: never click next twice on an unchanged step; 25 steps maximum.

On the final screen show: "Ready for your review", all values grouped by step, low-confidence fields, blanks, and AI-written answers.

## 6. Claude answers

- Each open question gets a **Draft with Claude** button in the side panel. "Draft all" is a separate button.
- Input: the question, character or word limit, job description, relevant resume facts, my extra facts, my tone notes, and an optional one-line instruction from me.
- Never send contact details, demographics, eligibility or salary.
- Output is structured: `answer`, `facts_used`, `missing_info`. Each entry in `facts_used` must point to a real profile fact. If something is missing, ask me instead of inventing it.
- Actions: edit, shorter, more specific, regenerate, insert, save to answers. Nothing is inserted until I click Insert.
- Enforce the length limit in code.
- Show an estimated cost per draft and a monthly total. Optional monthly cap.
- Skip AI drafting and warn me if the page says AI-written answers are not allowed.
- Optional setting, off by default: use Claude to classify unmatched labels. Send labels and options only, never my values.

The API key is one I create in the Claude Console. It is stored with `chrome.storage.local`, restricted to trusted contexts, and used only from the service worker. Direct browser calls suit a personal extension only; publishing would require a backend.

## 7. Sites

| Order | Site | Why |
| :- | :- | :- |
| 1 | Greenhouse | Usually single page. Includes embedded iframes |
| 2 | Lever, Ashby | Similar forms, different controls |
| 3 | Workday | Multi-step, sign-in, repeating sections. Hardest |
| 4 | Generic fallback | Any other site; more cautious thresholds |
| Later | iCIMS, SmartRecruiters, Workable | Add with the `ats-adapter` skill |

Every http and https site is granted at install, so no site asks for access first (my call, 2026-12-29). The page script does nothing until I click Fill.

## 7a. Verification codes

When a step asks for a one-time code, read the newest code (last 10 minutes) from Gmail's unread-inbox feed (mail.google.com/mail/u/0–2/feed/atom, fetched by the worker with my own sign-in; no tab), then from an open Gmail tab's inbox list, in place, without switching to it. Only an email that names this company, site or job platform counts. Fill it (one digit per box where the site uses boxes) and click Verify only when the code is all the page sends. Not signed in to Gmail and no Gmail tab, or no matching code within 90 s: leave it to me. Codes are never saved or learned.

## 8. Tracker

After I submit, detect the confirmation page or offer "Mark as applied". Save company, role, URL, date, ATS, resume used, answers given and status. Search, edit, CSV export. Warn me when I open a job I already applied to.

## 9. UI

- **Side panel**: detected job, resume picker, Fill / Pause / Stop, live progress, "needs you" list (click scrolls to the field), Claude drafts, final summary.
- **On page**: subtle outlines. Green is filled, amber is review, red is needs you. Always pair color with an icon. Removable.
- **Options**: profile, resumes, rules, saved answers, tracker, Claude settings, data export and full wipe.

## Acceptance checks

- With `gpa: always`, an optional GPA field is filled. With `required_only`, it is blank.
- Optional demographic questions receive no events at all. Required ones select decline. Required without a decline option pauses.
- A website field gets my site, and no form field ever gets a publication URL unless it asks for publications.
- A multi-step fixture ends on its review page and its submit counter is 0.
- A button labeled "Continue" that submits is not clicked in the trap fixture.
- An opposite-meaning sponsorship question is never answered from the authorization value.
- A cleared-on-blur React field is reported as failed, not filled.
- With no API key, everything except drafting works.
- With Claude features unused, a full run makes zero network requests from the extension.
- Hidden text in a job description telling the AI to do something has no effect on the draft.

## Decisions (Phase 0)

- **Demographics:** a required question gets the decline option. A saved real value is used only when a rule names that exact field (for example `gender`). The group rule `demographics` can only decline. A rule naming the field wins, so `pronouns: never` leaves a required pronouns question blank and flagged.
- **Fuzzy saved answers** are always suggestions and never fill. Filling with a review highlight at 0.6 to 0.9 applies only to label-to-profile-field matches.
- **GPA source:** `education_extras.gpa`, else the newest education entry. Same for graduation date.
- **ATS rules** live in `rules.ats`, alongside `rules.fields` and `rules.companies`.
- **ATS-prefilled values** (such as a Workday resume parse) are kept. Mismatches are flagged for review and are overwritten only with `overwrite: true`.
- **"Zero network requests"** means requests from extension contexts. The page's own requests, such as typeahead lookups, are not counted.
- **Match and resolve run in the service worker.** The content script receives only the values it fills, never the whole profile.

## Decisions (Phases 1 and 2)

- **Several resumes:** each resume keeps its own parsed history (`resumes[]` in the profile). A single `resume:` section in profile.yaml imports as the resume labelled "Default".
- **Custom fields** (`custom_fields`): your own questions, with a label, synonyms and a value. They match by exact wording first and fuzzily below 0.9, which fills with a review highlight. Their rules use the field's key.
- **Saved answers** follow the rule `saved_answers` (default `required_only`). A token without a value, such as `{{company}}` on an unknown company, makes the answer unusable.
- **Sponsorship:** "Do you require sponsorship?" with no time stated is read as now or in the future, and it is answered Yes if either stored answer is Yes. If either answer is unset, it asks.
- **Eligibility country** comes from the question, then the job's location, and is never assumed from the profile. Otherwise it asks.
- **A rule whose `when` fails** is skipped, and the next precedence level applies.
- **Two plausible fields for one label** (for example "GitHub or portfolio link") means no match: ask me.
- **"Current company" and "current title"** come only from a job marked current, never from the most recent past job.
