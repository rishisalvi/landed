# Changelog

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
