---
name: field-matching
description: How to map form questions to profile fields and pick the right option safely. Use when editing canonical fields, synonyms, confidence scoring, option matching, saved answers or fill rules, or when a field gets the wrong value.
---

# Field matching

A wrong answer is worse than a blank one. When two readings are plausible, ask me.

## Method

1. Normalize: lowercase, strip punctuation and asterisks, collapse spaces. Keep negations ("not", "without").
2. Match in this order: adapter mapping, `autocomplete`, exact synonym, saved question, fuzzy.
3. Use the section as context. "Name" under References is not my name. "Start date" under Experience is not my availability.
4. Return `{ field, confidence, evidence }` so the side panel can explain each choice.

## Pairs that must not be confused

| Question | Not the same as |
| :- | :- |
| Authorized to work in the US? | Require sponsorship? (often the opposite answer) |
| Sponsorship now? | Sponsorship now or in the future? |
| Legal name | Preferred name |
| Current salary | Desired salary (never answer the first) |
| Over 18? | Date of birth |
| Hispanic or Latino? | Race |
| Current company | Company being applied to |
| Previously employed here? | Previously applied here? |

Parse polarity explicitly for eligibility questions. "Can you work without sponsorship?" flips the answer. If the country isn't stated, infer it only from the job's location; if that's unclear, ask.

## Options

Map my value to the page's wording with a synonym table: "decline" matches "I don't wish to answer", "Prefer not to say" and similar. For ranges, compute membership ("3 years" fits "2-4"). Never pick "Other" or the closest option for sensitive fields.

For required demographic questions, pick only a true decline option. "No", "Other" and "I am not a veteran" are answers, not declines.

## Tests

Every mapping bug gets a row in the table-driven test: label, section, options, expected field, expected answer. Include near-miss negatives, not just matches.
