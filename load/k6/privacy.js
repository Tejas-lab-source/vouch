// k6 run -e BASE_URL=http://127.0.0.1:3000 -e USERS=load/out/users.json load/k6/privacy.js
// Phase 20: GET /v1/deck and /v1/matches with a mixed population of private and public
// profiles. The deck target is p95 < 800 ms (ADR 0083). The prepare script marks half of the
// seeded users private (see apps/api/scripts/load-prepare.js, `PRIVACY_SHARE`).
import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const users = JSON.parse(open(__ENV.USERS || '../out/users.json'));
const deckMs = new Trend('privacy_deck_ms', true);
const matchesMs = new Trend('privacy_matches_ms', true);

export const options = {
  scenarios: {
    deck: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 50,
      exec: 'deck',
    },
    matches: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      exec: 'matches',
    },
  },
  thresholds: {
    privacy_deck_ms: ['p(95)<800'],
    privacy_matches_ms: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
  },
};

const headers = (u) => ({
  headers: { authorization: `Bearer ${u.token}`, 'x-app-version': '1.0.0' },
});
const pick = () => users[Math.floor(Math.random() * users.length)];

export function deck() {
  const res = http.get(`${__ENV.BASE_URL}/v1/deck`, headers(pick()));
  deckMs.add(res.timings.duration);
  check(res, { ok: (r) => r.status === 200 });
}

export function matches() {
  const res = http.get(`${__ENV.BASE_URL}/v1/matches`, headers(pick()));
  matchesMs.add(res.timings.duration);
  check(res, { ok: (r) => r.status === 200 });
}
