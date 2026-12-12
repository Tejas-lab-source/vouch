# ADR 0127: Image sizes and placeholders in the feed

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision

- Club post images and event covers store `width`, `height` and a dominant colour (`#rrggbb`)
  for new uploads, computed by the existing sharp step when the 1080 variant is made. Old rows
  keep NULL; clients fall back to a square box and the muted surface colour.
- Views expose `{w400, w1080, width?, height?, color?}`; event cards gain `cover` (400 and 1080)
  next to `coverUrl`.
- Clients use `srcset` (400w, 1080w), `loading=lazy`, `width`/`height` and the colour as the
  placeholder (expo-image on mobile).
- `apps/api/scripts/backfill-image-dims.js` can fill old rows; it is optional and is not run in
  production by this phase.

## As built (Phase 25, 2026-12-12)

Views carry `width`, `height` and `color` for new uploads (sharp `describe` at processing) and event covers gain a 1080 variant. **The optional backfill script was not written:** older images have no size or colour, and the carousel falls back to a square frame on the surface colour. Writing to production image rows is the owner's call; the safer default was to leave old rows untouched.
