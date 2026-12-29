---
name: fix-fill
description: Diagnose and fix a field or step that went wrong on a real application.
disable-model-invocation: true
argument-hint: "[what happened]"
---

# Fix: $ARGUMENTS

1. Ask for what's missing: ATS, field label, expected versus actual, and the debug report from the side panel (values are redacted).
2. Find which stage failed: scan, match, resolve, fill, verify or navigation. Name the evidence before changing code.
3. Reproduce it in a fixture with a failing test. If you can't, say so and tell me what to capture.
4. Fix it at the lowest correct layer. Shared behavior goes in the engine; site quirks go in the adapter.
5. Run the full suite. Look for the same bug in the other adapters.
6. If the wrong value was filled, also check why confidence was high enough to fill it.
7. Tell me the cause, the fix, and one manual check.
