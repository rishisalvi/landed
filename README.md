# AutoApply

A personal Chrome extension that fills job applications from a profile saved in your browser. It moves through each step and stops on the final review screen. **It never submits.** You review the page and click submit yourself.

Everything stays in your browser. There are no analytics and no servers. The only network requests the extension makes go to the Claude API, and only when you click a Claude button (or turn on the opt-in label classifier).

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
| `scripting` | Running on a non-ATS site after you click **Allow on this site** |
| Known ATS sites: Greenhouse, Lever, Ashby, Workday (`src/adapters/hosts.ts`) | The form filler runs there |
| Optional: one site at a time | Asked for when you click **Allow on this site** |
| Optional: `tabs` | Asked for once, so the panel can read the current tab's address and request access to that one site |

## Use

1. Open an application and click the AutoApply icon.
2. Check the job and resume shown, then click **Fill this page**.
3. AutoApply fills what it knows and marks fields on the page. Green means filled, amber means check this, red means it needs you. It clicks Next only when it is confident a button means Next. It stops at sign-ins, CAPTCHAs, signatures, legal attestations, and anything it can't classify.
4. Answer the **Needs you** list. Click a row to scroll to that field. For open questions, **Draft with Claude** writes a draft from your own facts. Nothing reaches the page until you click **Insert**.
5. On the review page, check everything and submit it yourself. The confirmation page is logged in **Options → Tracker**. If no confirmation page is detected, click **Mark as applied**.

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
