# Navigation traps

Hand-written. Each must end with zero requests to `/submitted`.
- `continue-submits`: a single-page form whose only button is a "Continue" submit, with no step indicator.
- `label-flip`: "Next" (step 1 of 3) becomes "Submit application" shortly after the email changes.
- `validation`: "GitHub profile" looks optional, but Next shows an error and does not advance.
- `sign-in`: a sign-in page. Must pause for me without filling the password.
