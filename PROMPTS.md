# How to build AutoApply with Claude Code

## Setup

1. Unzip this folder, open a terminal in it, and run `git init`.
2. Skim `docs/SPEC.md` and change anything you disagree with.
3. Copy `profile.example.yaml` to `profile.yaml` and fill it in for yourself. You'll import it into the extension after Phase 1.
4. Start `claude` in the folder. Paste one phase at a time. Use a fresh session (`/clear`) for each phase.
5. Don't move on until you've done the manual check.

You need a Claude API key only for Phase 6. API use is billed separately from a Claude subscription.

---

## Phase 0: Plan and scaffold

> Read CLAUDE.md, docs/SPEC.md, profile.example.yaml and every skill in .claude/skills. Before writing code, list contradictions, risky assumptions and open questions in the spec, and ask me the ones that change the design. Then propose an architecture: message flow, storage layout, permissions with a reason for each, and the core TypeScript types. After I approve, scaffold the project with a side panel, options page, service worker and content script that can say hello to each other. Add typecheck, lint, Vitest, and one Playwright test that loads the built extension. Add profile.yaml, resumes, raw captures and .env files to .gitignore.

**Check:** the extension loads in `chrome://extensions` and the side panel opens.

## Phase 1: Profile and resume

> Build section 1 of the spec. Start with the Zod schema and YAML import/export, then the options page editor, then local PDF and DOCX resume parsing with a correction screen and a per-change diff. Keep role descriptions verbatim. Store the original resume file for uploading. Test with made-up resumes in three layouts, including one with two columns. Leave a disabled "Parse with Claude" button for Phase 6.

**Check:** import your real resume and `profile.yaml`; every job, date and bullet is right.

## Phase 2: Matching and rules

> Build sections 2 and 3 of the spec as pure, UI-free modules first, using the field-matching skill. Include the canonical field list, synonyms, polarity handling for eligibility questions, option matching, rule precedence and saved answers. Write table-driven tests with at least 80 realistic labels, including the confusable pairs. Then build the searchable rules table in options.

**Check:** set GPA to "always" and pronouns to "never", then reload and confirm they stick.

## Phase 3: Fill engine and Greenhouse

> Build section 4 of the spec using the form-filling skill, tested on a local kitchen-sink fixture that has every control type, a React-controlled input, a field that clears on blur, a hidden honeypot and a field that appears after another is answered. Then run the ats-adapter workflow for Greenhouse, both hosted and embedded. Ask me for captures when you need them. Show live results in the side panel, with click-to-scroll and on-page outlines.

**Check:** fill one real Greenhouse form. Compare every field, then close the tab or submit it yourself.

## Phase 4: Multi-step runs and safe stopping

> Build section 5 of the spec using the safe-navigation skill. Write all the required trap fixtures and tests before the navigation code. Include Pause, Resume, Stop, loop protection, recovery after a service worker restart, and the final review summary. Then try to break your own submit guard: list the ways it could be bypassed and add a test for each.

**Check:** press Stop mid-run; it halts at once. The multi-step fixture ends on review.

## Phase 5: Workday

> Run the ats-adapter workflow for Workday, one step at a time: sign-in pause, resume upload, personal info, experience, education, application questions, voluntary disclosures, self-identification, review. Reconcile entries Workday parsed from my resume instead of duplicating them. Stop on the review page. Ask me for a capture of each step before you code it.

**Check:** run two different companies' Workday sites and compare the work history closely.

## Phase 6: Claude answers

> Build section 6 of the spec using the claude-drafting skill. Check the current Claude API docs first. Build key storage and a "test key" button, then drafting, grounding checks, the edit controls, cost tracking and the monthly cap. Then enable "Parse with Claude" with a preview of what gets sent. Prove with a test that no API request happens without a click.

**Check:** draft a "Why us?" answer. Every claim in it should be true of you.

## Phase 7: Lever, Ashby and other sites

> Run the ats-adapter workflow for Lever, then Ashby. Then build the generic fallback with stricter confidence limits and on-click site permission. Report how many fields each adapter fills correctly, fills wrongly, and leaves to me across all fixtures. Treat any wrong fill as a bug.

**Check:** try one unfamiliar career site; it should leave gaps rather than guess.

## Phase 8: Tracker

> Build section 8 of the spec: confirmation detection, "Mark as applied", the searchable list, saved answers per application, CSV export and duplicate warnings.

**Check:** submit one application yourself and confirm it is logged.

## Phase 9: Audit

> Audit the finished extension as a skeptical reviewer. Check each hard rule in CLAUDE.md and each acceptance check in the spec, and cite the code and test that prove it. Look for unneeded permissions, personal data in logs, ways a web page could read my profile or trigger a run, prompt injection, and any route to a submit. Report findings by severity first. Fix them after I approve. Then write a README covering install, update, backup and full data wipe.

**Check:** read the findings yourself before approving fixes.

---

## Prompts to reuse

**Site not supported:** `/ats-adapter icims`

**Save a page for testing:** `/capture-fixture workday ~/Downloads/step2.html`

**Something filled wrong:** `/fix-fill Workday put my graduation date in the start date field`

**Add a field:**
> Add a canonical field for security clearance: schema, options editor, synonyms, default policy "ask", and tests with near-miss negatives.

**After a site redesign:**
> The Lever adapter stopped finding fields. Compare the new capture in fixtures/lever/ with the old one, tell me what changed, then repair it with the ats-adapter workflow.

## Skills in this kit

| Skill | Runs | Job |
| :- | :- | :- |
| `form-filling` | Automatically | Setting and verifying inputs, dropdowns, uploads |
| `field-matching` | Automatically | Mapping questions to your data without mix-ups |
| `safe-navigation` | Automatically | Advancing steps and never submitting |
| `claude-drafting` | Automatically | API calls, grounding, privacy |
| `ats-adapter` | When you type it | Adding or repairing a site |
| `capture-fixture` | When you type it | Making safe offline test pages |
| `fix-fill` | When you type it | Debugging a bad fill |
