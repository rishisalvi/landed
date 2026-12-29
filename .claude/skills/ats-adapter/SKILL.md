---
name: ats-adapter
description: Add or repair support for one job application site, such as Greenhouse, Lever, Ashby or Workday.
disable-model-invocation: true
argument-hint: "[ats-name]"
---

# Add or repair an adapter: $ARGUMENTS

1. **Get a fixture.** Check `fixtures/$0/`. If it's missing, ask me to run `/capture-fixture` steps and wait. Don't invent the site's markup from memory.
2. **Map it.** List every control, label source, required marker, navigation button and step in a short table. Show me anything the generic engine already handles, so the adapter stays small.
3. **Write tests** against the fixture: detection, field mapping, options, repeating sections, stopping point.
4. **Implement** in `src/adapters/$0/`:

```ts
interface Adapter {
  id: string;
  matches(url: URL, doc: Document): boolean;
  jobInfo(doc: Document): { company?: string; role?: string; description?: string };
  scan?(root: ParentNode): FieldDescriptor[];        // only if generic scan falls short
  mapField?(f: FieldDescriptor): FieldMatch | null;
  fillStrategies?: Partial<Record<ControlType, FillStrategy>>;
  classifyNav?(el: HTMLElement, doc: Document): NavKind;
  step?(doc: Document): { index: number; total?: number; isReview: boolean };
  pauseReason?(doc: Document): PauseReason | null;
}
```

5. **Prefer stable hooks:** `data-*` attributes, `name`, ARIA roles, label text. Avoid generated class names and `nth-child`.
6. **Verify** the whole suite passes and the submit count is 0. Give me manual steps for one real posting, which I run myself.

## Things to check per site

These are starting points to confirm against the fixture, not facts to code from.

- **Greenhouse:** hosted boards versus boards embedded in a company site by iframe; custom select controls; location typeahead; demographic section at the end.
- **Lever:** resume upload may prefill other fields, so wait for it; custom question cards; consent boxes.
- **Ashby:** single-page app; button-style yes/no answers; typeaheads.
- **Workday:** `data-automation-id` hooks; per-company sign-in (pause); resume parsing that creates entries; segmented dates; nested dropdowns; "Save and Continue" steps; separate review page.
