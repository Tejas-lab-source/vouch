// Phase 15B: the club feed under load (ADR 0045). Plain k6 JavaScript (not Node).
// Reads the feed (first page and the next), opens club pages and shared posts, and toggles
// "Interested". Run like beta-10x.js through load/run.sh's stack, with the prepared users:
//   docker run --rm --network host -v "$PWD/load:/load" grafana/k6 run /load/k6/feed.js
// Targets (beta x10): p95 < 300 ms for the feed, no errors besides 429 from the toggle limit.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://api:3000';
const DURATION_S = Number(__ENV.DURATION_S || 120);
const RATE = Number(__ENV.FEED_RATE || 200); // feed opens per second
const users = JSON.parse(open('../out/users.json'));
const HEADERS = { 'x-app-version': '1.0.0', 'content-type': 'application/json' };
const auth = (u) => ({ headers: { ...HEADERS, authorization: `Bearer ${u.token}` } });

const feedFirst = new Trend('route_getFeed_first', true);
const feedNext = new Trend('route_getFeed_next', true);
const clubPage = new Trend('route_listClubPosts', true);
const interest = new Trend('route_markInterested', true);
const errors = new Counter('http_errors');

export const options = {
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'max', 'count'],
  scenarios: {
    feed: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: `${DURATION_S}s`,
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  thresholds: {
    route_getFeed_first: ['p(95)<300'],
    route_getFeed_next: ['p(95)<300'],
    http_errors: ['count<10'],
  },
};

export default function () {
  const user = users[Math.floor(Math.random() * users.length)];
  const first = http.get(`${BASE}/v1/feed?limit=20`, auth(user));
  feedFirst.add(first.timings.duration);
  if (!check(first, { 'feed 200': (r) => r.status === 200 })) {
    errors.add(1);
    return;
  }
  const body = first.json();
  if (body.nextCursor) {
    const next = http.get(`${BASE}/v1/feed?limit=20&cursor=${body.nextCursor}`, auth(user));
    feedNext.add(next.timings.duration);
    if (next.status !== 200) errors.add(1);
  }
  const post = body.items[Math.floor(Math.random() * Math.max(1, body.items.length))];
  if (!post) return;
  if (Math.random() < 0.3) {
    const club = http.get(`${BASE}/v1/clubs/${post.club.clubId}/posts?when=upcoming`, auth(user));
    clubPage.add(club.timings.duration);
    if (club.status !== 200) errors.add(1);
  }
  if (Math.random() < 0.1) {
    const method = post.interested ? 'DELETE' : 'POST';
    const res = http.request(
      method,
      `${BASE}/v1/feed/posts/${post.postId}/interest`,
      null,
      auth(user),
    );
    interest.add(res.timings.duration);
    if (res.status !== 200 && res.status !== 429) errors.add(1);
  }
}
