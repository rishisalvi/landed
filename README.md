<p align="center"><img src="public/icon/128.png" width="96" alt="Landed's pixel robot" style="image-rendering: pixelated"></p>

<h1 align="center">Landed</h1>

<p align="center">A Chrome extension that fills job applications from a profile kept in your browser, moves through every step, and stops on the final screen so you can review and submit.</p>

<p align="center"><b>It never submits. It never guesses. Nothing leaves your browser.</b></p>

<p align="center">
  <img src="docs/images/side-panel.png" height="360" alt="Side panel after a fill: the job, the resume, and Ready for your review">
  &nbsp;
  <img src="docs/images/on-page-card.png" height="110" alt="The small on-page card with Autofill and Details">
</p>

## What it does

- **Fills the whole application.** Contact details, links, education, work history, work authorization, demographics as you saved them, and common yes/no questions, across Greenhouse, Lever, Ashby, Workday and most company careers sites.
- **Uploads your resume** to file boxes, hidden uploaders and "Upload Resume" buttons, without opening a file window. A transcript and a references file saved in **Resumes** go wherever an application asks for them.
- **Moves step to step** and stops on the review page. It clicks Next only when it's sure the button means Next, follows an **Apply** button to the real form, and saves entry forms ("Save education entry") it filled. It adds a block for each job, school and website of yours where the page has Add buttons. Before clicking Next it stops if anything on the step needs you or is worth checking; turn off **Go to the next step by itself** (Options → Rules) to review every step and click Next yourself.
- **Finds embedded forms.** If nothing is detected, **Force detect** in the side panel rescans every frame and opens an embedded board's form as its own page.
- **Survives a reinstall.** A copy of everything is kept in `Downloads/Landed/landed-backup.json`, and a fresh install offers to restore it.
- **Stays out of your way.** A small tab sits folded on the edge of the page. Fields you're typing in are left alone, and **Ctrl+Q** turns it off and on.
- **Leaves you the hard parts.** Passwords, CAPTCHAs, signatures, legal attestations and government IDs are always left to you, along with anything it isn't sure of, listed under **Needs you**.
- **Plays like a game.** Every application earns XP toward your next level, with a daily streak, a quest bar for each page, and badges in the Tracker, kept at the bottom of the panel and the Tracker, out of the way. It's all worked out from your own log, in your browser.
- **Claude drafts on request.** Open questions can be drafted from your own facts. Nothing reaches the page until you click **Insert**.

### Privacy

There are no analytics and no servers. The extension makes only two kinds of network request:

- **Claude API:** only when you click a Claude button (or turn on the opt-in label classifier).
- **Your Gmail:** only when a step asks for a one-time verification code. It reads Gmail's unread-inbox feed with your own Gmail sign-in, or an open Gmail tab, and uses a code only from an email for that site in the last 10 minutes. Codes are never saved.

## Install

You need Chrome 116 or later and Node.js 20 or later.

```sh
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick `.output/chrome-mv3`.
3. Pin Landed to the toolbar. Clicking it opens the side panel.
4. Open the options page: right-click the icon, then **Options**. Import your `profile.yaml` (use `profile.example.yaml` as a template) or fill in the Profile tab. Then add a resume (PDF or DOCX) in Resumes.

Optional: to use Claude drafting, add a key in **Options → Claude** and click **Test key**. Create the key in the Claude Console at platform.claude.com, under API keys. Without a key, everything except Claude features works.

### Permissions

| Permission | Why |
| :- | :- |
| `storage` | Your profile, resumes, saved answers and tracker, in this browser only |
| `unlimitedStorage` | Lets saved files pass Chrome's 10 MB limit, such as a scanned references PDF |
| `sidePanel` | The side panel |
| `scripting` | Adding the form filler to tabs that were open before Landed was installed or reloaded |
| All `http` and `https` sites | Applications live on many sites (ATS boards, company careers pages, embedded iframes), so the filler runs everywhere without asking each time. It does nothing on a page until it looks like an application or you start a run. Gmail is read only for verification codes |
| `downloads` | The automatic backup file, `Downloads/Landed/landed-backup.json`, so a reinstall keeps your data |
| `downloads.ui` | Hides the download bubble while that file is rewritten |
| Optional: `tabs` | Asked for once, so the panel can read the current tab's address |

## Use

1. Open an application. A small **Landed tab** sits folded on the right edge of the page. Click it and then **Autofill**, or open the side panel (toolbar icon) and click **Fill this page**. With **auto-start** on (Options → Rules), it starts by itself.
2. Landed fills what it knows and moves through the steps. It clicks Next only when it is confident a button means Next. It stops at sign-ins, CAPTCHAs, signatures, legal attestations, and anything it can't classify. Outlines on the page show what happened: green filled, amber check this, red needs you. **Hide outlines** in the side panel turns them off.
3. You can keep typing while it fills. A field you're typing in is left to you, and your cursor stays where it was.
4. Answer what it left to you, on the page or in the panel's **Needs you** list (click a row to scroll to the field). Then go to the next step yourself: filling carries on there without another click. For open questions, **Draft with Claude** writes a draft from your own facts; nothing reaches the page until you click **Insert**.
5. On the review page, check everything and submit it yourself. The confirmation page is logged in **Options → Tracker**. If no confirmation page is detected, click **Mark as applied**.

### On/off key

**Ctrl+Q** (on a Mac, **Control+Q**, not Command+Q) turns Landed off and on in the current tab: off pauses so you can change things by hand, on carries on, or starts filling if nothing is running. The current key is shown in the side panel and in **Options → Rules**. To change it, click **Change key** there, or open `chrome://extensions/shortcuts`, find Landed, and type a new key.

**Ctrl+Shift+K** (Mac: **Control+Shift+K**) fetches the verification code for the site you're on from your Gmail and types it into the code box. It waits up to a minute for the email to arrive. It uses the same rules as during a run: the email must name the site and be from the last 10 minutes, and the code is never saved.

### What it answers for you

- Your profile: name, contact, links, education, work history (role descriptions as bullets; past-job locations only when required; the whole education section, dates included, always), work authorization and sponsorship as saved, demographics as saved.
- Yes/no questions from your saved data: age, relocation, in-office or hybrid, local to an area, currently enrolled, graduation and start dates asked as yes/no, travel, full time (and full-time internships), driver's license, background check, clearance, non-compete, previous employment (including as an intern or contractor), family or business ties to the company, a thesis for your university, being considered for other roles, texts about your application, CPT/OPT (from your saved visa status), returning to school, a year of your degree completed (from its start date), a GPA of at least X (from your saved GPA), and hiring accommodations (your saved answer).
- Location, state and country dropdowns from your profile; pronouns and preferred name (your first name) only when required.
- Required acknowledgments: certifications that your answers are true, at-will statements, and required terms and conditions, each flagged for you to check. Never signatures or marketing opt-ins.
- Demographic questions: optional ones are left alone; required ones get the decline option ("Prefer not to say", "Not Declared", "Not Specified"). A required veteran question with no decline option gets "I am not a protected veteran".
- The disability form (CC-305): your name and today's date. Employee ID is never filled.
- Skills: "Experience with React?" and "Select skills that align with your background" from the skills on your resume. Missing skills and years of experience are left to you.
- "How did you hear about us?": your saved answer, else LinkedIn, else the company's careers site.
- Verification codes from your Gmail (see above), today's date, and answers it learned from what you typed before (shown in **Options → Saved answers**).

Anything it isn't sure of is left to you. It never guesses facts.

## Update

```sh
git pull
npm install
npm run build
```

Then open `chrome://extensions` and click the reload icon on Landed. Your data stays: reloading an unpacked extension keeps its storage.

**Remove** deletes everything Landed stored. If you remove it and load it again, Options shows **Restore your data** at the top: pick `Downloads/Landed/landed-backup.json` and everything comes back, API key included.

## Backup

**Automatic:** Landed rewrites `Downloads/Landed/landed-backup.json` a few seconds after any change, quietly and without adding to your downloads list. It holds everything, **including your API key**, so keep it private and never put it in a repo or a shared folder. Nothing is sent anywhere. The first copy is written after your first change once a profile exists.

By hand, in **Options → Import / export**:

- **Download full backup** saves one JSON file. It contains your profile, resumes and their files, saved answers, tracker, and Claude settings. **It does not include the API key.** The file holds all your personal data, so keep it somewhere private.
- **Restore from backup** replaces everything stored with the file's contents. The file is checked first, and an invalid file changes nothing. Your current API key is kept.
- **Export YAML** saves only the profile and rules, in the same format as `profile.yaml`. Use it to edit your profile by hand, then import it again. Import shows each change for you to accept.

## Full data wipe

In **Options → Import / export → Delete everything**, type `DELETE` and click **Delete all Landed data**. This removes:

- profile, resumes and resume files, saved answers, tracker
- the Claude API key, settings and monthly spend
- any run in progress
- the automatic backup file's contents (it is emptied, so the data can't come back)
- access to sites you allowed, plus the optional `tabs` permission

To remove the extension's data entirely from Chrome as well:

1. Run the wipe above.
2. Click **Remove** on Landed in `chrome://extensions`.
3. If you used Claude, revoke the API key in the Claude Console.
4. Delete `Downloads/Landed/`, any backup files and `profile.yaml` copies you kept.

## Settings

<img src="docs/images/settings.png" width="720" alt="Settings: the Profile tab with contact details and links">

## Develop

```sh
npm run dev        # Chrome with the extension loaded, rebuilt on save
npm run check      # typecheck, lint, unit tests, then build and end-to-end tests
```

Tests use only the local pages in `fixtures/` and never real job sites. The Claude API is mocked in tests. `docs/SPEC.md` is the spec, and `CLAUDE.md` lists the hard rules.

### Adding a site adapter

Adapters are built from real captures, never from memory. For each step of an application, open DevTools → Elements, right-click `<html>`, choose **Copy → Copy outerHTML**, and save it under `raw-captures/<site>/` (gitignored). Then run `/capture-fixture` to sanitize it into `fixtures/<site>/`, and `/ats-adapter` to build the adapter.

## Credits

The pixel font is [Silkscreen](https://github.com/googlefonts/silkscreen) by Jason Kottke, under the SIL Open Font License (`public/fonts/OFL.txt`). The robot sprite is drawn in `src/assets/sprite.json`; `node scripts/icons.mjs` redraws the toolbar icons from it.
