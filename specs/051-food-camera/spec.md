# Spec 051: The Food camera (barcode scanner)

**Board:** LP-36 · **Epic:** Food · **Status:** built

## Why

Logging is the daily habit; the centre button should make it the easiest thing in the app
(owner, 2026-11-29). Point the camera at a packet and it is found; take a photo of a meal and the
AI reads it (LP-37).

## What people see

1. The **+** opens the Food camera (`/log`): live camera, an aiming frame, **Search** at the top,
   the shutter and the photo library at the bottom, and **Food · Post** modes.
2. A barcode in the frame is read by itself. The food (own first, then the world database) opens
   in the log sheet at one serving; recording it returns to the camera ("Logged X. Scan the next
   one.").
3. A code nobody has: **Add it** (the new food keeps the code), **Search**, **Scan again**. No
   connection: says so and offers search (own foods with the code still work offline).
4. The shutter or a library photo: for now a card saying meal reading comes next, with Search.
5. **Post** switches to the new post page; its header has **Food · New post**. The + opens the
   mode used last on this device. A page, which cannot log food, gets the new post page.

## Rules

- Frames are read on the device; only the code is sent, to our API.
- The reader's WebAssembly is served from this site, at the pinned package version.
- CSP gains `'wasm-unsafe-eval'` only; JavaScript eval stays refused in production.
- `/log` is not a tab: no header or tab bar, never kept mounted.

## Tests

- `barcode-reader.spec.ts`: check digits, and the served WASM matching the installed version.
- `csp.spec.ts`: `'wasm-unsafe-eval'` present, `'unsafe-eval'` absent in production.
- `portal.spec.ts`: `/log` belongs to Food.
- `e2e/tests/08-food-camera.spec.ts`: a drawn EAN-13 on a fake camera is read and logged with no
  tap; Post and back; an unknown code offers to add it.
