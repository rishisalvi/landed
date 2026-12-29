# Greenhouse fixture

- **Source:** a real job-boards.greenhouse.io application page, captured 2026-12-28 and sanitized with `scripts/sanitize-capture.mjs --empty`. Scripts, trackers, iframes, tokens and external resources were removed, and personal data was replaced with the persona.
- **Served at:** `https://job-boards.greenhouse.io/example/jobs/100`.
- **State of the capture:** some react-select dropdowns had answers chosen before capture. Their chosen value element remains, so the engine reads them as answered. The resume had been attached, so the upload control is absent.
- **SIMULATED:** only the submit counter (`window.__submitCount`). The dropdowns don't open, because their option markup was never captured.
- **Hooks:** `#application-form`, fixed ids (`first_name`, `last_name`, `email`, `phone`, `country` (the phone country code), `candidate-location`, `gender`, `hispanic_ethnicity`, `veteran_status`), and `.iti__*` for the phone picker.
- **Still needed:** a capture with a dropdown open, a capture before attaching the resume, and the embedded (iframe) version.
