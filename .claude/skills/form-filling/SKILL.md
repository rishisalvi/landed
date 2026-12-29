---
name: form-filling
description: How to reliably read and set web form controls from a Chrome content script. Use when writing or debugging scanning, filling or verification code, or when a filled value disappears, a dropdown won't select, or a resume upload is ignored.
---

# Form filling

A value on screen is not proof the page accepted it. Always verify after filling.

## Text inputs in React and similar

Setting `el.value` directly is often ignored. Use the native setter, then dispatch events:

```ts
const proto = el instanceof HTMLTextAreaElement
  ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
el.dispatchEvent(new Event('input', { bubbles: true }));
el.dispatchEvent(new Event('change', { bubbles: true }));
```

Focus first and blur last (`focusout` bubbles, `blur` doesn't); many forms validate on blur. For elements inside iframes, use that frame's own prototypes.

## Other controls

- **Native select:** match an option by value, then normalized text, then synonyms. Dispatch `input` and `change`.
- **Radio and checkbox:** call `.click()` only when the state differs. If the input is hidden, click its label.
- **Custom combobox:** focus, open (often needs `mousedown`, not just `click`), wait for the listbox, click the option. Listboxes are often rendered at the end of `body`; follow `aria-controls`.
- **Async typeahead:** type, wait for results to stop changing, pick only a confident match. If none, close it and report. Don't leave raw text behind.
- **Dates:** detect the format from placeholder, segments or `type`. Fill month and year separately when split.
- **File upload:** build a `DataTransfer`, add the `File`, set `input.files`, dispatch `input` and `change`. Confirm the filename appears. Fall back to a drop event on the dropzone.
- **Rich text:** focus the contenteditable and insert as input events, not `innerHTML`.

Events from a content script are not trusted (`isTrusted` is false). If a control rejects them, report it as "needs you". Don't add the `debugger` permission to get around it.

## Finding the label

Try in order: `aria-labelledby`, `aria-label`, `label[for]`, wrapping label, `fieldset` legend, nearest question container text, placeholder. For radio and checkbox groups, the question is the group's label and each input's label is an option.

Required: `required`, `aria-required`, an asterisk, or "(required)". If unclear, record `unknown` and treat it as required, except for demographic questions: leave those untouched and list them for review.

Skip hidden and offscreen fields. They may be honeypots, and filling them can flag the application.

## Waiting

Wait for a condition with `MutationObserver` and a timeout. No fixed sleeps. Filling one field can reveal others, so rescan until no new fields appear (5 passes at most). Re-query elements after each re-render instead of keeping old references.

## Verify

After settling, re-read the value, check `aria-invalid` and nearby error text, and return a typed result: `filled | failed | needs_user` with a reason. Never report success from "no exception thrown".
