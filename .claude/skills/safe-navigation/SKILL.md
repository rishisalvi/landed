---
name: safe-navigation
description: How to move through multi-step applications without ever submitting. Use for any code that clicks buttons, advances steps, detects the final page, or saves and resumes run state.
---

# Safe navigation

Failing to advance is a small annoyance. Submitting by accident can't be undone. Always prefer to stop.

## Button classification

Return `next | submit | other | unknown` with evidence.

- **Submit, always blocks:** submit, apply, finish, complete, send application, "agree and ...", or `type=submit` with no evidence of a later step.
- **Next needs two signals:** next-like text ("Next", "Continue", "Save and continue", "Review") plus one of: adapter confirms it, a step indicator shows later steps, or a known review page follows.
- A single signal is `unknown`. Stop.
- "Apply" on a job description page starts the application. Let me click it, unless the adapter knows that exact page.

Keep one function that clicks navigation controls. Re-classify the live element right before clicking, since text can change after a render. Add a lint rule or test that fails on `form.submit`, `requestSubmit`, synthetic Enter, or navigation clicks elsewhere in `src/`.

## State machine

`idle -> scanning -> filling -> verifying -> advancing -> scanning ... -> review_ready`

Any state can go to `paused(reason)` or `stopped`.

- Keep run state in `chrome.storage.session`, keyed by tab ID. The service worker can be shut down at any time, and content scripts die on page loads.
- Store step fingerprints (URL, heading, field set). An unchanged fingerprint after a click means validation failed or navigation stalled: read the errors, pause, don't click again.
- Resume only in the same tab and on the same application. If the job changes, reset.
- Check for Stop before every fill and every click.

## Pauses

Sign-in, account creation, CAPTCHA, signature, attestation and legal consent always pause. Don't fill part of them. Tell me what to do, then wait for Resume.

## Required tests

Single page; three steps plus review; "Continue" that submits; a button whose label changes from Next to Submit; validation error; worker restart mid-run; Stop mid-fill. Each fixture counts submissions and the count must be 0.
