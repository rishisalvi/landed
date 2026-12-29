# Ashby fixture

- **Source:** a real jobs.ashbyhq.com application tab, captured 2026-12-28 and sanitized with `scripts/sanitize-capture.mjs --empty`.
- **Served at:** `https://jobs.ashbyhq.com/example/abc/application`.
- **SIMULATED:** only the submit counter. The location typeahead and the date picker have no script behind them.
- **Hooks:** `data-field-path="_systemfield_*"` and `.ashby-application-form-autofill-*` (the autofill uploader, which is never used). The date picker takes MM/DD/YYYY, the format seen in the capture.
- **Still needed:** a capture with a dropdown or typeahead open.
