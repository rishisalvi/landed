# Changelog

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
