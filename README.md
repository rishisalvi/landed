# AutoApply

A personal Chrome extension that fills job applications from a profile saved in your browser. It moves through each step and stops on the final review screen. **It never submits.** You review the page and click submit yourself.

Everything stays in your browser. There are no analytics and no servers. The extension makes only two kinds of network request:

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
3. Pin AutoApply to the toolbar. Clicking it opens the side panel.
4. Open the options page: right-click the icon, then **Options**. Import your `profile.yaml` (use `profile.example.yaml` as a template) or fill in the Profile tab. Then add a resume (PDF or DOCX) in Resumes.

Optional: to use Claude drafting, add a key in **Options → Claude** and click **Test key**. Create the key in the Claude Console at platform.claude.com, under API keys. Without a key, everything except Claude features works.

### Permissions

| Permission | Why |
| :- | :- |
| `storage` | Your profile, resumes, saved answers and tracker, in this browser only |
| `sidePanel` | The side panel |
| `scripting` | Adding the form filler to tabs that were open before AutoApply was installed or reloaded |
| All `http` and `https` sites | Applications live on many sites (ATS boards, company careers pages, embedded iframes), so the filler runs everywhere without asking each time. It does nothing on a page until it looks like an application or you start a run. Gmail is read only for verification codes |
| Optional: `tabs` | Asked for once, so the panel can read the current tab's address |

## Use

1. Open an application. A small **AutoApply card** appears in the bottom-right corner. Click **Autofill** there, or open the side panel (toolbar icon) and click **Fill this page**. With **auto-start** on (Options → Rules), it starts by itself.
2. AutoApply fills what it knows and moves through the steps. It clicks Next only when it is confident a button means Next. It stops at sign-ins, CAPTCHAs, signatures, legal attestations, and anything it can't classify. Outlines on the page show what happened: green filled, amber check this, red needs you. **Hide outlines** in the side panel turns them off.
3. You can keep typing while it fills. A field you're typing in is left to you, and your cursor stays where it was.
4. Answer what it left to you, on the page or in the panel's **Needs you** list (click a row to scroll to the field). Then go to the next step yourself: filling carries on there without another click. For open questions, **Draft with Claude** writes a draft from your own facts; nothing reaches the page until you click **Insert**.
5. On the review page, check everything and submit it yourself. The confirmation page is logged in **Options → Tracker**. If no confirmation page is detected, click **Mark as applied**.

### On/off key

**Ctrl+Q** (on a Mac, **Control+Q**, not Command+Q) turns AutoApply off and on in the current tab: off pauses so you can change things by hand, on carries on, or starts filling if nothing is running. The current key is shown in the side panel and in **Options → Rules**. To change it, click **Change key** there, or open `chrome://extensions/shortcuts`, find AutoApply, and type a new key.

### What it answers for you

- Your profile: name, contact, links, education, work history (role descriptions as bullets; past-job locations and degree dates only when required), work authorization and sponsorship as saved, demographics as saved.
- Yes/no questions from your saved data: age, relocation, in-office or hybrid, local to an area, currently enrolled, graduation and start dates asked as yes/no, travel, full time, driver's license, background check, clearance, non-compete, previous employment.
- Skills: "Experience with React?" and "Select skills that align with your background" from the skills on your resume. Missing skills and years of experience are left to you.
- "How did you hear about us?": your saved answer, else corporate or company website, else LinkedIn.
- Verification codes from your Gmail (see above), today's date, and answers it learned from what you typed before (shown in **Options → Saved answers**).

Anything it isn't sure of is left to you. It never guesses facts.

## Update

```sh
git pull
npm install
npm run build
```

Then open `chrome://extensions` and click the reload icon on AutoApply. Your data stays: reloading an unpacked extension keeps its storage.

**Do not click Remove** on the extension. That deletes all its stored data. If you must reinstall, download a full backup first (see below).

## Backup

In **Options → Import / export**:

- **Download full backup** saves one JSON file. It contains your profile, resumes and their files, saved answers, tracker, and Claude settings. **It does not include the API key.** The file holds all your personal data, so keep it somewhere private.
- **Restore from backup** replaces everything stored with the file's contents. The file is checked first, and an invalid file changes nothing. Your current API key is kept.
- **Export YAML** saves only the profile and rules, in the same format as `profile.yaml`. Use it to edit your profile by hand, then import it again. Import shows each change for you to accept.

## Full data wipe

In **Options → Import / export → Delete everything**, type `DELETE` and click **Delete all AutoApply data**. This removes:

- profile, resumes and resume files, saved answers, tracker
- the Claude API key, settings and monthly spend
- any run in progress
- access to sites you allowed, plus the optional `tabs` permission

To remove the extension's data entirely from Chrome as well:

1. Run the wipe above.
2. Click **Remove** on AutoApply in `chrome://extensions`.
3. If you used Claude, revoke the API key in the Claude Console.
4. Delete any backup files and `profile.yaml` copies you kept.

## Develop

```sh
npm run dev        # Chrome with the extension loaded, rebuilt on save
npm run check      # typecheck, lint, unit tests, then build and end-to-end tests
```

Tests use only the local pages in `fixtures/` and never real job sites. The Claude API is mocked in tests. `docs/SPEC.md` is the spec, and `CLAUDE.md` lists the hard rules.

### Adding a site adapter

Adapters are built from real captures, never from memory. For each step of an application, open DevTools → Elements, right-click `<html>`, choose **Copy → Copy outerHTML**, and save it under `raw-captures/<site>/` (gitignored). Then run `/capture-fixture` to sanitize it into `fixtures/<site>/`, and `/ats-adapter` to build the adapter.
