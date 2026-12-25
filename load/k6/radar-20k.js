// Phase 18, Stage 6: Radar at the 20,000-student scale (docs/phases/phase-18-radar-completion-report.md).
// ACTIVE students have a session on. Each pings every 5 minutes (the server's interval), looks at
// Nearby once a minute (the screen's refresh), and waves now and then. A "lecture break" burst
// adds a short spike of Nearby calls. Plain k6 JavaScript; run through load/run-radar.sh.
// Phase 29 (Radar 2.0, RADAR2=1): students turn Radar ON (PUT /v1/radar/presence) instead of a
// session, the background sender sends a position every 60 s (PING_EVERY_S defaults to 60), a
// student presses Start Searching about every 5 minutes (POST /v1/radar/search), the campus map
// is fetched every 5 minutes, and "wave" becomes a Radar like from the latest search.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:53000';
const DURATION_S = Number(__ENV.DURATION_S || 300);
const ACTIVE = Number(__ENV.ACTIVE || 2000);
const RADAR2 = __ENV.RADAR2 === '1';
const PING_EVERY_S = Number(__ENV.PING_EVERY_S || (RADAR2 ? 60 : 300));
const NEARBY_EVERY_S = Number(__ENV.NEARBY_EVERY_S || (RADAR2 ? 300 : 60));
const WAVE_EVERY_S = Number(__ENV.WAVE_EVERY_S || 600);
const MAP_EVERY_S = Number(__ENV.MAP_EVERY_S || 300);
const users = new SharedArray('users', () =>
  JSON.parse(open('../out/radar-users.json')).slice(0, ACTIVE),
);
const N = users.length;
const HEADERS = { 'x-app-version': '1.0.0', 'content-type': 'application/json' };
const auth = (u) => ({ headers: { ...HEADERS, authorization: `Bearer ${u.token}` } });

const pingTrend = new Trend('route_radarPing', true);
const nearbyTrend = new Trend('route_radarNearby', true);
const nearbyBurst = new Trend('route_radarNearby_burst', true);
const waveTrend = new Trend('route_radarWave', true);
const startTrend = new Trend('route_radarStart', true);
const mapTrend = new Trend('route_radarMap', true);
const errors = new Counter('http_errors');
let shown = 0;
/** Prints the first few failures (status and error code only; never a position). */
const why = (name, res) => {
  if (shown++ < 8) console.error(`${name}: ${res.status} ${String(res.body).slice(0, 160)}`);
};
const cardsSeen = new Trend('cards_per_nearby');

export const options = {
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'avg', 'max', 'count'],
  scenarios: {
    // Everyone turns Radar on in the first minute: a session and a first position.
    prime: {
      executor: 'shared-iterations',
      exec: 'prime',
      vus: 100,
      iterations: N,
      maxDuration: '10m',
    },
    ping: {
      executor: 'constant-arrival-rate',
      exec: 'ping',
      rate: Math.max(1, Math.round((N / PING_EVERY_S) * 100)),
      timeUnit: '100s',
      duration: `${DURATION_S}s`,
      startTime: '3m',
      preAllocatedVUs: 50,
      maxVUs: 400,
    },
    nearby: {
      executor: 'constant-arrival-rate',
      exec: 'nearby',
      rate: Math.max(1, Math.round((N / NEARBY_EVERY_S) * 100)),
      timeUnit: '100s',
      duration: `${DURATION_S}s`,
      startTime: '3m',
      preAllocatedVUs: 100,
      maxVUs: 800,
    },
    wave: {
      executor: 'constant-arrival-rate',
      exec: 'wave',
      rate: Math.max(1, Math.round((N / WAVE_EVERY_S) * 100)),
      timeUnit: '100s',
      duration: `${DURATION_S}s`,
      startTime: '3m',
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
    ...(RADAR2
      ? {
          map: {
            executor: 'constant-arrival-rate',
            exec: 'map',
            rate: Math.max(1, Math.round((N / MAP_EVERY_S) * 100)),
            timeUnit: '100s',
            duration: `${DURATION_S}s`,
            startTime: '3m',
            preAllocatedVUs: 20,
            maxVUs: 200,
          },
        }
      : {}),
    // A lecture ends: for 10 s, 5x the usual number of people open Radar.
    burst: {
      executor: 'constant-arrival-rate',
      exec: 'burst',
      rate: Math.max(5, Math.round((N / NEARBY_EVERY_S) * 5)),
      timeUnit: '1s',
      duration: '10s',
      startTime: `${180 + Math.round(DURATION_S / 2)}s`,
      preAllocatedVUs: 200,
      maxVUs: 1000,
    },
  },
  thresholds: {
    route_radarPing: ['p(95)<800'],
    route_radarNearby: ['p(95)<800'],
    route_radarWave: ['p(95)<800'],
    ...(RADAR2 ? { route_radarMap: ['p(95)<800'] } : {}),
    http_errors: ['count<1'],
  },
};

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
/** POSTs need an idempotency key (one fresh key per call here). */
const post = (u, path, body) =>
  http.post(`${BASE}${path}`, JSON.stringify(body), {
    headers: { ...auth(u).headers, 'idempotency-key': uuid() },
  });
const put = (u, body) => http.put(`${BASE}/v1/radar/position`, JSON.stringify(body), auth(u));
/** A position inside the person's own cell: a few metres of GPS noise, never a new cell. */
const here = (u) => ({
  lat: u.lat + (Math.random() - 0.5) * 0.00004,
  lng: u.lng + (Math.random() - 0.5) * 0.00004,
  accuracyM: 20,
});

export function prime() {
  const u = users[exec.scenario.iterationInTest % N];
  const s = RADAR2
    ? http.put(`${BASE}/v1/radar/presence`, '{}', auth(u))
    : post(u, '/v1/radar/session', {});
  startTrend.add(s.timings.duration);
  if (!check(s, { 'on 200': (r) => r.status === 200 })) return (why('on', s), errors.add(1));
  const p = put(u, here(u));
  pingTrend.add(p.timings.duration);
  if (!check(p, { 'first ping 200': (r) => r.status === 200 }))
    (why('first ping', p), errors.add(1));
}

export function ping() {
  const u = users[exec.scenario.iterationInTest % N];
  const res = put(u, here(u));
  pingTrend.add(res.timings.duration);
  if (!check(res, { 'ping 200': (r) => r.status === 200 })) (why('ping', res), errors.add(1));
}

/** Radar 2.0 searches (POST, nothing cached); Radar 1 opened Nearby. */
const look = (u) =>
  RADAR2 ? post(u, '/v1/radar/search', {}) : http.get(`${BASE}/v1/radar/nearby`, auth(u));

export function nearby() {
  const u = users[(exec.scenario.iterationInTest * 7) % N];
  const res = look(u);
  nearbyTrend.add(res.timings.duration);
  if (!check(res, { 'nearby 200': (r) => r.status === 200 }))
    return (why('nearby', res), errors.add(1));
  cardsSeen.add(res.json('cards').length);
}

export function burst() {
  const u = users[Math.floor(Math.random() * N)];
  const res = look(u);
  nearbyBurst.add(res.timings.duration);
  if (!check(res, { 'burst nearby 200': (r) => r.status === 200 })) errors.add(1);
}

export function wave() {
  const u = users[(exec.scenario.iterationInTest * 13) % N];
  const list = look(u);
  if (list.status !== 200) return errors.add(1);
  const cards = list.json('cards');
  if (cards.length === 0) return;
  const target = cards[Math.floor(Math.random() * cards.length)].card.userId;
  const res = RADAR2
    ? post(u, '/v1/radar/swipes', { swipeId: uuid(), targetId: target, direction: 'like' })
    : post(u, '/v1/radar/waves', { targetId: target });
  waveTrend.add(res.timings.duration);
  if (!check(res, { 'wave 200': (r) => r.status === 200 })) errors.add(1);
}

export function map() {
  const u = users[(exec.scenario.iterationInTest * 11) % N];
  const res = http.get(`${BASE}/v1/radar/map`, auth(u));
  mapTrend.add(res.timings.duration);
  if (!check(res, { 'map 200': (r) => r.status === 200 })) (why('map', res), errors.add(1));
}

export function handleSummary(data) {
  return { [`/out/radar-${__ENV.MODE || 'run'}.json`]: JSON.stringify(data, null, 2) };
}
