# Workday fixtures

- **Source:** one real *.myworkdayjobs.com application (6 steps), captured 2026-12-28 and sanitized with `scripts/sanitize-capture.mjs`. Values stay prefilled, because reconciling Workday's resume parse is the point.
- **Files:** `03` My Information, `04` My Experience (after the resume parse: 5 jobs, 1 school), `06` Application Questions 1 of 2, `07` Voluntary Disclosures, `09` Review.
- **Served at:** `https://example.wd5.myworkdayjobs.com/en-US/Careers/job/x/apply/<file>`.
- **SIMULATED:** only the submit counter. Dropdowns, prompts and step changes have no script, so each page is tested on its own.
- **Hooks:** `data-automation-id` throughout: `formField-*`, `progressBarActiveStep`, `pageFooterNextButton`. That button reads "Submit" on Review, so the adapter never trusts the id alone.
- **Still needed:** sign-in, the "Autofill with Resume / Apply Manually" start page, Application Questions 2 of 2, and a dropdown open.
