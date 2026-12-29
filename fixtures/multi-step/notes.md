# Multi-step fixture

Hand-written. Three steps plus a review page, served at `https://boards.greenhouse.io/multi/step1` and on.
SIMULATED: step 1 and 3 navigate with `type=button` Next buttons; step 2 is SPA-style (a `type=submit`
"Save and continue" whose handler prevents the real submit, so `__submitCount` counts 1 per click there:
tests count real submits by watching for requests to `/submitted`). Review page has the only real submit.

`confirmation.html` stands in for the page an ATS shows after I submit (tracker tests). Served at `/multi/thanks`.
