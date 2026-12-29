---
name: capture-fixture
description: Turn a saved application page into a sanitized, offline test fixture.
disable-model-invocation: true
argument-hint: "[ats-name] [saved-html-path]"
---

# Capture a fixture: $ARGUMENTS

If no file path was given, tell me how to capture one: open the application with a throwaway or empty form, expand dropdowns of interest, and save the rendered DOM (DevTools, Elements, right-click `<html>`, Copy outerHTML). I should do one file per step, including the review page, without submitting.

With a file:

1. Remove all scripts, trackers, tokens, hidden CSRF values, cookies and session IDs.
2. Replace any personal data with the fake persona in `fixtures/persona.json`. Search for email, phone and name patterns, and show me what you changed.
3. Point every form action and link to a local stub. No request may leave the machine.
4. Add a small script that reproduces only the behavior we need: controlled inputs, dropdown opening, async results, next steps. Mark it as simulated.
5. Add a submit handler that increments `window.__submitCount`.
6. Save to `fixtures/<ats>/<step>.html` with a `notes.md`: source site, capture date, and what is simulated.
7. Add a smoke test that loads it offline.

Delete the raw capture after I confirm, and never commit it.
