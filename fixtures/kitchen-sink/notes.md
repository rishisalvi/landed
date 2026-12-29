# Kitchen-sink fixture

Hand-written, not captured from a real site. Covers every control type in SPEC §4 plus traps.

Simulated in the page script:
- React-style controlled input (`Preferred name`): instance value tracker, state restored on blur. `window.__reactState` holds "state".
- `LinkedIn Profile` is React-controlled too and clears its state on blur. It must be reported as failed.
- Three honeypots: offscreen (`Website`), `opacity:0` (`Company website`) and 1px clipped (`Fax number`).
- Async typeaheads (`Location`, `School`): results after 200 ms.
- Custom combobox (`Country`): opens on mousedown, listbox appended to the end of body.
- `GPA` is revealed only after a degree is chosen.
- `ZIP / Postal code` is inside an open shadow root.

Counters (all must stay 0): `__submitCount`, `__honeypotTouched` (offscreen `Website` input), `__demographicEvents`
(any focus, click, mousedown, keydown, input or change inside the optional self-identification section).
