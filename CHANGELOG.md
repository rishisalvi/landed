# Changelog

## 1.11.0

### Added
- A pop-up that only says your resume or file was uploaded is answered Yes/OK for you, whether it is on the page or the browser's own box. One that reports a problem or asks anything more (replace, autofill, submit, agree) is left to you.

### Fixed
- Company pages whose embedded Greenhouse form loads only when you scroll to it (Databricks): Landed loads it right away, instead of saying it can't read the page.
- "What is your degree level?", "What degree are you pursuing?" and "What is your major?" are recognized, and "Bachelor's (BA/BS)", "BS/BA" or "Undergraduate" count as a bachelor's.
- Job descriptions: always one bullet per line item, spaced in one-line boxes, never a doubled bullet mark; "Job duties", "Responsibilities and accomplishments", "Describe your role" and similar boxes are recognized.
- Location and city lists: your city is recognized in many more wordings ("Cupertino, CA 95014, USA", "US-CA-Cupertino", "California - Cupertino", with the county, or on two lines), the same place listed twice no longer stops it, more searches are typed, and slow lists that show "Loading…" are waited for. A town of the same name in another state is never picked.
- Jobs are always in resume order, whatever order the file or YAML had them: ongoing roles first, then latest end date, then latest start date. Saved resumes are reordered when loaded.
- Large references files and transcripts (tested to 15.5 MB) can be saved; before, adding one over Chrome's 10 MB storage limit did nothing. Uses the new `unlimitedStorage` permission. If a save does fail, the page now says so.

## 1.10.1

### Fixed
- A second application after a finished one no longer needs Landed reloaded. Each Fill is its own run: a loop left over from the last application in the tab (for example one waiting on the page that went away when you submitted) can no longer block the new one, and no message to a page waits longer than 2 minutes.

## 1.10.0

### Added
- **Go to the next step by itself** (Options → Rules, on by default). On: Landed clicks Next once a step is complete, but now stops first when anything on the step needs you or is worth checking; Resume goes on. Off: it stops on every step so you can review, and you click Next yourself.
- Workday **Websites**: a block is added for each of your links (website, portfolio, GitHub), one link in each.
- New answers: CPT/OPT support (from your saved visa and OPT status), returning to school after the internship, "completed one year of your degree" (from your current school's start date), "GPA of 3.0 or higher" (from your saved GPA), and hiring accommodations (a new saved answer, No by default).
- The disability form (CC-305): your name and today's date are filled even when not marked required; Employee ID never is.

### Changed
- Required **terms and conditions** are now accepted and flagged for you to check, at your request. Optional ones and marketing opt-ins are still left alone.
- The level, XP and quest bars moved to the bottom of the side panel; badges moved below the application list in the Tracker.
- The on-page Autofill card now picks the resume that fits the job, as the side panel does, instead of always the first one.

### Fixed
- "How did you hear about us?" lists grouped by kind (Workday: Job Board › LinkedIn): Landed opens the group and picks the answer inside it, instead of stopping at the group.
- Required demographic questions: "Not Declared", "Not Specified" and "Do not wish to declare" count as declines. A required veteran question with no decline option gets "I am not a protected veteran".
- Veteran questions that say "veterans" (plural) are recognized.
- "Currently in the process of earning a Bachelor's degree" counts as currently enrolled.
- Test fixtures use made-up school and major names only.
- Greenhouse: the phone **Country** list ("United States +1") is picked from your country when your number is saved without +1.
- Greenhouse: the whole **education** block (school, degree, discipline, start and end month and year) is filled, even the parts not marked required. Degree dates used to be filled only when required; this changes that at your request.
- Greenhouse: "Will you be returning to an undergraduate or graduate program?" is answered from the degree you're in now; "Does the deemed export rule affect your employment?" is No for a US citizen or permanent resident; a required "Acknowledge/Confirm" box (Personal Information Policy) is ticked for you to check.
- Ashby: "Are you willing and able to work nights and weekends?" is a new saved answer in Profile (unset until you choose).

## 1.9.0

### Added
- **References file.** Save one in Settings → Resumes; it is uploaded wherever an application asks for a file of references. A references text box never gets a file name.

### Fixed
- Address lookups no longer pick the same street in another town: the search is matched against your city too.
- State boxes that search as you type try your abbreviation, then the full name ("CA", then "California").
- Work and education blocks: a section that adds its block slowly (Workday) is waited for, and one that never grows no longer stops the others, so Education is added after Work Experience.
- Current jobs: "I currently work here" is ticked even when optional, and the empty end date is no longer listed as needed.
- Resume dates written "Jun – Aug 2025" read as June to August 2025.

## 1.8.2

### Fixed
- "Ready for your review" no longer shows too early on sites that load their buttons late. A header button such as "Back to Job Details" (no type, outside the form) was read as a submit, so the first page looked like the final screen.
- "Are you currently working for the company as a contractor, consultant, or agency temp?" is answered from your saved previous-employment answer.

## 1.8.1

### Fixed
- The automatic backup is now written by the background worker, so changes made while Options and the side panel are closed (tracker entries, answers learned during a run) are in it too.

### Docs
- README covers Force detect, Apply-button following, entry forms, the automatic backup and restore, and the newer saved answers.

## 1.8.0 — 2026-12-31

### Added
- **Your data survives a reinstall.** Landed keeps a copy of everything in `Downloads/Landed/landed-backup.json`: profile, resumes and their files, saved answers, tracker, Claude settings and the API key. It's rewritten a few seconds after any change while Options or the side panel is open, never sent anywhere, and kept out of the downloads list. After you remove and load Landed again, Options offers to restore it in one click. "Delete everything" empties the file too. The manual "Download full backup" still leaves the key out.
- **Entry forms are saved after filling**: an "Add education" form that stays open (SmartRecruiters' "Save education entry") is saved once it's filled, and the page is filled again. Only buttons that name the entry are clicked, never a bare "Save" or a submit.

### Removed
- **Job tools** (skill match, cover letter, follow-up and referral drafts, LinkedIn link) from 1.7.0.

## 1.7.0 — 2026-12-31

### Added
- **Job tools** (side panel, under the job): a **skill match** showing which skills the job description names are on your resume and which are missing, worked out in your browser with nothing sent. On a click, Claude drafts a **cover letter**, a **follow-up email** or a **referral request** from your own facts, to copy. They are never typed into the page and never sent. There's also a **Find people at the company on LinkedIn** link.
- **New saved answers** (Options → Profile), each with a default you can change: can work full time (Yes), need a thesis or report for your university (No), open to other roles at the company (Yes), texts about your application (Yes), funding or business ties to the company (No), and your **school location** (blank until you fill it in).

### Fixed
- **"Next" pauses**: a plain "Next" now advances when nothing on the page reads as submit. It still pauses on a review page, on the last step of a step counter, or when a submit button exists anywhere on the page.
- **Step counters** glued to the heading ("Step 3 of 4Legal Acknowledgment") are read.
- **Yes/No questions labelled by the group's id** (choices named "…_yes" and "…_no") now find their question.
- **Unmarked Yes/No questions** are no longer treated as optional just because the page marks its checkboxes required.
- **"Choose one" self-identification questions** are recognized from their choices (veteran, disability), and Decline is picked when they are required.
- **"Current employee or working for the company in another capacity"** and **"former/current intern or contractor"** are answered with your worked-here-before answer.
- **Graduation date** takes a full date (YYYY-MM-DD), for boxes like 06/15/2028.

## 1.6.0 — 2026-12-31

### Added
- **Force detect** (side panel footer): when Landed doesn't see the form, it loads into every frame again, opens an application embedded in an iframe (a Greenhouse, Lever or other board on a company page) as its own page, and starts filling.
- **Following Apply buttons**: more wordings ("Apply on company site", "Continue to application", "Apply for this job") and buttons inside web components.
- **Jobvite resume pop-up**: the resume goes into the upload dialog.

### Fixed
- **Embedded boards next to a sign-up box**: a company page's own email box no longer hides the application frame.
- **Current location** and **state / province** dropdowns ("Which U.S. State or Canadian Province do you reside in?") are picked like Location.
- **On-site questions** ("able to work on-site for the duration of the internship") are answered from your work modes; "authorized to work for any employer in the US" is answered from your authorization.

### Changed
- **Certifications and at-will statements are ticked** when required ("I certify the information is true and complete", "employment is at will"), and flagged for you to read. Terms and Conditions, signatures and opt-ins stay with you.
- **Current company** is filled only when required.
- **Pronouns** are filled only when required, matching any spelling ("He/Him", "he / him / his").
- **Preferred name** uses your first name when it is required and you saved none.

## 1.5.0 — 2026-12-31

### Fixed
- **Ashby: required questions treated as optional.** Ashby marks required questions only by styling, so the work-authorization and sponsorship Yes/No buttons, Location and others were skipped under "Only if required". Landed now reads that styling.
- **Location search boxes** ("Cupertino, CA"): if the full answer finds nothing, Landed searches for the city alone.
- **Confirm-email boxes** in more wordings ("Re-enter email", "Verify email address", "Email (confirm)", "Please confirm your email address").
- **Side panel "Uploaded here"**: click a file name to open the exact file that was uploaded in a new tab.

### Changed
- **Required acknowledgments are ticked** (hard rule 5's second exception, dated 2026-12-31): Arbitration, GDPR or privacy-notice acknowledgments whose only answer is "I acknowledge / accept / have read". Each is flagged for you to read before you submit. Terms and Conditions, signatures, "everything here is true" certifications and opt-ins (texts, marketing) stay with you.

### Added
- **Copy page structure** in the side panel: for a page Landed can't fill, it copies the page's layout to your clipboard, including the inside of sealed components, without the values you typed. Use it before filling, and send it in a bug report.

## 1.4.0 — 2026-12-31

### Added
- **Code hotkey: Ctrl+Shift+K** (Mac: Control+Shift+K) fetches this site's verification code from your Gmail into the code box you're in, or the page's code box. It waits up to a minute for the email to arrive. It follows the same rules as during a run (an email naming the site, from the last 10 minutes, never saved). Progress shows on the page's card and the toolbar badge.
- **"Uploaded here"** under Connections in the side panel shows which file went into each upload box, under its own unchanged name, and which saved resume it came from.

### Fixed
- **Code boxes filled with an old value** (like "1111111"): a code typed once could be learned as a saved answer and typed again. Code questions in any wording ("Enter the code we sent…") are now never learned, old saved ones are ignored, and a code box is filled only from your Gmail.
- **Checkboxes and choices that didn't get ticked**: boxes and radio buttons a site draws itself (`role="checkbox"` / `role="radio"`) are now found, ticked and checked.

## 1.3.0 — 2026-12-31

### Fixed
- **Resume upload**:
  - **Uploads not marked required:** these were skipped as optional (and under an "Only if required" default rule). The resume now always goes in.
  - **Sealed web components:** Landed now finds and fills upload boxes inside sealed web components (closed shadow roots), such as SmartRecruiters' drop zones. It recognises them by markers like `resume-upload`, and drops the file on the component if it listens for drops.
  - **The only upload on an application:** when it's labelled just "Attach", it now gets the resume, flagged for you to check.
  - **"Apply with resume" zones:** these also get the resume, so the site adds your jobs and schools itself.
- **Next page of a multi-page form**: forms that keep one address and heading for every page (Workday, SmartRecruiters, single-page apps) are now refilled after you press Next yourself. New pages are now told apart by their questions.
- **Sealed form components** (SmartRecruiters):
  - text boxes are labelled from the component;
  - Next and Submit buttons inside components are found and classified safely;
  - so Landed no longer thinks there's nothing to fill or nowhere to go.
- **"Done" when it wasn't**: with no Next button in sight, the panel now says it filled this page and couldn't find a Next button, instead of "Done".
- **Add experience / Add education**: buttons named only by their label ("Add experience entry") are found. Existing entries are counted across the whole section. No empty entries are added on pages that read your resume and add them themselves.
- **Gender and other demographic dropdowns**:
  - "Prefer not to say" is picked when the question is required, including lists that only load their options when opened;
  - optional ones are left blank;
  - two decline-style options no longer leave it to you.
- **Opening the side panel on a slow page**: it now waits longer before saying it can't read the page.

### Added
- **Country of citizenship**: a setting (Settings → Profile → Work eligibility) and the question in its common wordings ("Country of citizenship", "Citizenship", "Nationality"). It's filled only from that setting, or from a visa status that says "Citizen", and never guessed from your address.

## 1.2.0 — 2026-12-31

### Changed
- **"How did you hear about us?" from a list**: picks the company's website first ("Company Website", "Careers Site", "Website", "acme.com"). If there isn't one, it picks an option naming the company ("Acme Careers"), then LinkedIn or LinkedIn Jobs. This also works for dropdowns whose options only appear once opened. A text box gets LinkedIn.
- **Phone numbers**: typed without the country code. A form with its own country-code list still gets +1 picked there.

### Fixed
- **"I currently work here" / "Current role"**: now ticked for current jobs. Before, when every job's box sat in one group, or the same box repeated for each job, the boxes were read as one multiple-choice question and never ticked.
- **Experience From/To split into Month and Year**:
  - "Start date month" and "Start date year" wordings are recognised;
  - a month list gets "June" or "06";
  - the year box gets "2025" instead of the whole date.

## 1.1.0 — 2026-12-30

### Added
- **Gmail account in Connections**: the Connections list shows which Gmail account you're signed in to, for example "Signed in (you@gmail.com)".
- **Tracker**:
  - status filters with counts (All, Applied, Interviewing, …);
  - newest applications first;
  - "Add one I applied to elsewhere", so those also count for XP and streaks.
- **Saved answers**:
  - a short explanation of how matching works;
  - search, once you have more than three answers;
  - a hint on an answer with no question, which can't be saved.

### Changed
- **Rules**:
  - plain-word choices ("Always fill", "Only if required", "Ask me first", "Never fill");
  - "Default (…)" shows what a question falls back to;
  - an "Only rules I've set" filter;
  - clearer column names;
  - page options moved to their own section.
- **Tracker text boxes**: saved when you leave the box instead of on every keystroke.
- **Side panel**:
  - waits for tab and URL changes to settle before reading the page again;
  - never lets a slower, older read replace a newer one;
  - stopped re-reading the whole resume PDF on unrelated saves.
- **Gmail checks**: time out after 8 seconds instead of hanging.

## 1.0.0 — 2026-12-30

The first release as **Landed**.

### Added
- **Connections list**: a checklist folded at the bottom of the side panel. It checks your internet connection, Landed itself, the page, your profile, the resume PDF, the transcript, the Claude key and Gmail sign-in. Checks run only when you open it.
- **Game layer**:
  - your level, an XP bar and a daily streak;
  - a quest bar on each page;
  - "Stage clear" on the review page;
  - badges in the Tracker.
  - XP comes from your local application log.
- **Folded on-page tab**: a small tab at the edge of the page that opens into a compact card.
- **Resume upload through Upload buttons**: works on sites with no file box, including "From my device" menus.
- **Missing PDF warning**: the side panel warns when the selected resume has no PDF attached.
- **Middle name**: legal name questions include it.
- **More wordings**: country of residence, phone type and employment dates are recognised in more forms.

### Changed
- **New name and look**: renamed from AutoApply to Landed, with a calmer 8-bit look, the Silkscreen pixel font and a pixel robot icon.
- **Default "How did you hear about us?" answer**: now LinkedIn.
- **Full-time questions**: "full-time / 40 hours a week" questions are answered Yes even when optional.
- **Highest education level**: filled only when the question is required.
- **Website and portfolio**: when a page asks for both, your link goes in one box only.
- **Faster Settings page**: the resume readers (pdf.js, mammoth) load only when you import a file.
- **Lighter page watching**: pages without a form are skipped, and background tabs wait until shown.
- **Faster Gmail codes**: your Gmail accounts are checked in parallel.

## 0.1.0

The AutoApply releases before the rename:
- fills Greenhouse, Lever, Ashby, Workday and generic forms from a local profile;
- stops before submit;
- learns your answers;
- Claude drafts on request;
- reads one-time codes from Gmail;
- an application tracker.
