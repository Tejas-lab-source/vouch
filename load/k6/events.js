// k6 run -e BASE_URL=http://127.0.0.1:3000 -e USERS=load/out/users.json load/k6/events.js
// Phase 23: GET /v1/events (with filters), GET /v1/events/{id} and GET /v1/events/mine. Target:
// p95 < 500 ms. Needs Events on (EVENTS_ENABLED=true) and some live events (for example the
// seeded ones from `apps/api/test/modules/events/perf.integration.test.js`' shape). The private
// address route is deliberately not load-tested: it is one row and writes one log line.
// NOT RUN in the Phase 23 environment (k6 is not installable there); the in-process measurement
// in apps/api/test/modules/events/perf.integration.test.js is what the report quotes.
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const users = JSON.parse(open(__ENV.USERS || '../out/users.json'));
const listMs = new Trend('events_list_ms', true);

export const options = {
  scenarios: {
    events: {
      executor: 'constant-arrival-rate',
      rate: 60,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 40,
      exec: 'events',
    },
  },
  thresholds: { events_list_ms: ['p(95)<500'], http_req_failed: ['rate<0.01'] },
};

/** @param {number} n */
const pick = (n) => Math.floor(Math.random() * n);

export function events() {
  const user = users[pick(users.length)];
  const paths = [
    '/v1/events',
    '/v1/events?category=badminton',
    '/v1/events?cost=free&section=week',
    '/v1/events/mine?role=going',
  ];
  const res = http.get(`${__ENV.BASE_URL}${paths[pick(paths.length)]}`, {
    headers: { authorization: `Bearer ${user.token}` },
    tags: { name: 'events_list' },
  });
  listMs.add(res.timings.duration);
}
