// k6 run -e BASE_URL=http://127.0.0.1:3000 -e USERS=load/out/users.json load/k6/search.js
// Phase 21: GET /v1/search/people with a mix of name-only, name plus filters and filter-only
// queries. Target: p95 < 800 ms (ADR 0090). Needs Search on (SEARCH_ENABLED=true plus the two
// secrets) and the seeded users to have chosen a discoverability, for example (after seeding):
//   INSERT INTO search.settings (user_id, discoverability, chosen_at, updated_at)
//   SELECT id, 'my_college', now(), now() FROM identity.users WHERE status = 'active'
//   ON CONFLICT (user_id) DO UPDATE SET discoverability = 'my_college';
// Raise SEARCH_PER_MINUTE and SEARCH_PER_DAY for the
// run, or the per-person limits (6 a minute, 30 a day) will answer 429 and are counted below.
// NOT RUN in the Phase 21 environment (k6 is not installable there); the in-process
// measurement in apps/api/test/modules/search/perf.integration.test.js is what the report quotes.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const users = JSON.parse(open(__ENV.USERS || '../out/users.json'));
const searchMs = new Trend('search_people_ms', true);
const limited = new Counter('search_limited');
const NAMES = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sneha', 'Tanvi', 'Vivaan'];

export const options = {
  scenarios: {
    search: {
      executor: 'constant-arrival-rate',
      rate: 40,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 40,
      exec: 'search',
    },
  },
  thresholds: { search_people_ms: ['p(95)<800'], http_req_failed: ['rate<0.01'] },
};

/** @param {number} n */
const pick = (n) => Math.floor(Math.random() * n);

export function search() {
  const user = users[pick(users.length)];
  const name = NAMES[pick(NAMES.length)];
  const queries = [
    `name=${name}`,
    `name=${name.slice(0, 4)}&course=${1 + pick(6)}`,
    `course=${1 + pick(6)}&homeState=IN-MH`,
    `homeState=IN-KA&interests=${101 + pick(5)}`,
  ];
  const res = http.get(`${__ENV.BASE_URL}/v1/search/people?${queries[pick(queries.length)]}`, {
    headers: { authorization: `Bearer ${user.token}` },
    tags: { name: 'search_people' },
  });
  searchMs.add(res.timings.duration);
  if (res.status === 429) limited.add(1);
  check(res, { 'search ok or limited': (r) => r.status === 200 || r.status === 429 });
}
