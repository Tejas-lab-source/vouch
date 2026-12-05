// Phase 17, Stage 5: students swiping at the 20,000-student rate (docs/phases/PHASE-17.md).
// 20 swipes a second for the whole run, plus one burst of 100 swipes in one second in the
// middle. Each swipe comes from a student's own deck (a deck call when their cards run out).
// Plain k6 JavaScript. Run through load/run-recs.sh.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:53000';
const DURATION_S = Number(__ENV.DURATION_S || 180);
const RATE = Number(__ENV.SWIPES_PER_S || 20);
const SWIPERS = Number(__ENV.SWIPERS || 3000);
const users = new SharedArray('users', () =>
  JSON.parse(open('../out/users.json')).slice(0, SWIPERS),
);
const HEADERS = { 'x-app-version': '1.0.0', 'content-type': 'application/json' };
const auth = (u) => ({ headers: { ...HEADERS, authorization: `Bearer ${u.token}` } });

const deckTrend = new Trend('route_getDeck', true);
// The steady 20 swipes a second and the burst of 100 at once are reported apart.
const deckSteady = new Trend('route_getDeck_steady', true);
const swipeBurst = new Trend('route_swipe_burst', true);
const swipeTrend = new Trend('route_swipe', true);
const errors = new Counter('http_errors');

export const options = {
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'avg', 'max', 'count'],
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate',
      exec: 'swipe',
      rate: RATE,
      timeUnit: '1s',
      duration: `${DURATION_S}s`,
      preAllocatedVUs: 60,
      maxVUs: 400,
    },
    // 100 students who already hold cards swipe in the same second (their decks are fetched in setup).
    burst: {
      executor: 'per-vu-iterations',
      exec: 'burst',
      vus: 100,
      iterations: 1,
      startTime: `${Math.round(DURATION_S / 2)}s`,
      maxDuration: '30s',
    },
  },
  thresholds: { route_getDeck_steady: ['p(95)<100'], http_errors: ['count<1'] },
};

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
export function setup() {
  return Array.from({ length: 100 }, (_, i) => {
    const user = users[i * 7];
    const deck = http.get(`${BASE}/v1/deck`, auth(user));
    return { user, targetId: deck.status === 200 ? deck.json('cards.0.userId') : null };
  });
}

export function burst(data) {
  const { user, targetId } = data[(exec.vu.idInTest - 1) % data.length];
  if (!targetId) return;
  const res = http.post(
    `${BASE}/v1/swipes`,
    JSON.stringify({ swipeId: uuid(), targetId, direction: 'pass' }),
    auth(user),
  );
  swipeBurst.add(res.timings.duration);
  if (!check(res, { 'burst swipe 200': (r) => r.status === 200 })) errors.add(1);
}

let me = null;
let cards = [];

export function swipe() {
  if (!me || cards.length === 0) {
    me = users[Math.floor(Math.random() * users.length)];
    const deck = http.get(`${BASE}/v1/deck`, auth(me));
    deckTrend.add(deck.timings.duration);
    deckSteady.add(deck.timings.duration);
    if (!check(deck, { 'deck 200': (r) => r.status === 200 })) return errors.add(1);
    cards = deck.json('cards').map((c) => c.userId);
    if (cards.length === 0) return;
  }
  const targetId = cards.shift();
  const res = http.post(
    `${BASE}/v1/swipes`,
    JSON.stringify({ swipeId: uuid(), targetId, direction: Math.random() < 0.4 ? 'like' : 'pass' }),
    auth(me),
  );
  swipeTrend.add(res.timings.duration);
  if (!check(res, { 'swipe 200': (r) => r.status === 200 })) errors.add(1);
}

export function handleSummary(data) {
  return { [`/out/recs-${__ENV.MODE || 'run'}.json`]: JSON.stringify(data, null, 2) };
}
