# Phase 15B: time to open Chats, before and after route splitting

Owner decision D5: chat, onboarding and the realtime client are lazy-loaded and prefetched when
the browser is idle right after the first render, and opening Chats must not get slower.

- **Before:** `main` at `2945e0c` (everything in the first JavaScript; 181.6 KB gzipped).
- **After:** Phase 15B, Stage 0 (157.0 KB gzipped).
- **How:** `E2E_PERF=1 pnpm --filter @vouch/web exec playwright test e2e/perf.spec.js`, on the
  same machine, one after the other. Each run reloads the signed-in app and waits for the tab
  bar; Chats is opened at once and after 2 s idle, then the conversation is opened. There are 5
  runs per row, timed with `locator.waitFor`.
- **Result:** no regression. Every difference is within the run-to-run spread (about ±40 ms
  locally, ±10 ms on the slow network). Opening Chats at once never waits for a download: the
  chunk is either prefetched already, or it arrives with the first idle period, before the
  click is handled.

| Network                   | Step                      | Before (median, ms) | After (median, ms) | Before (runs)           | After (runs)            |
| ------------------------- | ------------------------- | ------------------- | ------------------ | ----------------------- | ----------------------- |
| Local network             | First screen after reload | 58                  | 62                 | 56, 83, 113, 58, 57     | 113, 54, 62, 116, 56    |
| Local network             | Open Chats at once        | 118                 | 84                 | 118, 151, 120, 79, 72   | 126, 62, 138, 84, 70    |
| Local network             | Open Chats after 2 s idle | 57                  | 59                 | 110, 57, 114, 47, 53    | 62, 47, 62, 59, 59      |
| Local network             | Open the conversation     | 119                 | 120                | 122, 120, 118, 118, 119 | 131, 117, 120, 119, 129 |
| 100 ms latency, 10 Mbit/s | First screen after reload | 320                 | 313                | 330, 322, 308, 307, 320 | 311, 318, 311, 323, 313 |
| 100 ms latency, 10 Mbit/s | Open Chats at once        | 223                 | 229                | 237, 223, 222, 228, 222 | 228, 235, 225, 231, 229 |
| 100 ms latency, 10 Mbit/s | Open Chats after 2 s idle | 206                 | 205                | 219, 223, 206, 206, 202 | 201, 213, 203, 210, 205 |
| 100 ms latency, 10 Mbit/s | Open the conversation     | 203                 | 212                | 220, 219, 202, 203, 197 | 197, 212, 214, 219, 197 |
