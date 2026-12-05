# 0048 — Dependency overrides for the audit findings of 2026-12

- Status: Accepted (owner, Phase 16 approval of 2026-12-05)
- Phase: 16, Stage 0

## Context

`pnpm audit --prod` failed on main (`26f1171`) and the CI job "Lint, format, boundaries, tests"
went red. Five advisories, all in transitive packages:

| Package       | Advisory (vulnerable → patched)         | Reached through                                    |
| ------------- | --------------------------------------- | -------------------------------------------------- |
| `ws`          | high, `>=8.0.0 <8.23.0` → `>=8.23.0`    | `apps/api` → `@socket.io/redis-adapter` → `ws`     |
| `engine.io`   | high, `<6.6.13` → `>=6.6.13`            | `apps/api` → `socket.io` → `engine.io`             |
| `cross-spawn` | critical and high, `<7.1.1` → `>=7.1.1` | `apps/mobile` → `expo` → `@expo/cli`               |
| `node-forge`  | low, `<=1.4.3` → `>=1.4.4`              | `apps/mobile` → `expo` → `@expo/cli`               |
| `minimatch`   | low, `>=11.0.6 <=11.0.9` → `>=11.0.10`  | `apps/api` → `@fastify/swagger-ui`; `expo` tooling |

`ws` and `engine.io` are in the API runtime (the socket gateway). The others are build tooling
of the mobile app.

## Decision

Pin the patched ranges with `overrides` in `pnpm-workspace.yaml` (the place of the earlier
Phase 14 overrides), each with a range that only matches the vulnerable versions, so a later
release is never held back. The old `minimatch` override moved from `^11.0.1` to `^11.0.10`.

No application code changes and no new dependencies.

## Proof

- `pnpm audit --prod`: no known vulnerabilities.
- Socket and chat tests (`test/modules/chat`, the security integration test) and the invariants
  `chat-gateway-failover`, `chat-load-smoke` (25,000 messages, none lost) and `socket-memory`.
- `expo export` for Android and iOS (`pnpm --filter @vouch/mobile export:check`).

## Consequences

- A new advisory in these packages shows up in CI as before; the fix is to raise the override.
- `ws` 8.23 and `engine.io` 6.6.13 are patch-level releases of the lines we already used.
