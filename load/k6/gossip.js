// Phase 19: Gossip under a light load (docs/phases/phase-19-gossip-completion-report.md).
// Students open the Gossip tab and the club feed (which carries Gossip cards), react, run the
// composer's live check, and post now and then (the instant checks run in the request; the
// moderation check runs in the worker with the fake adapter). Plain k6 JavaScript; run through
// load/run-gossip.sh. The report is the p95 of each route; no 5xx and no 429 is allowed.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:53000';
const DURATION_S = Number(__ENV.DURATION_S || 120);
const ACTIVE = Number(__ENV.ACTIVE || 500);
const READ_PER_S = Number(__ENV.READ_PER_S || 20);
const users = new SharedArray('users', () =>
  JSON.parse(open('../out/users.json')).slice(0, ACTIVE),
);
const N = users.length;
const HEADERS = { 'x-app-version': '1.0.0', 'content-type': 'application/json' };
const auth = (u) => ({ headers: { ...HEADERS, authorization: `Bearer ${u.token}` } });
const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/** A UUIDv7 (the post id is chosen by the client and must be one). */
const uuid7 = () => {
  const ms = Date.now().toString(16).padStart(12, '0');
  const rnd = () => Math.floor(Math.random() * 16).toString(16);
  const hex = (n) => Array.from({ length: n }, rnd).join('');
  return `${ms.slice(0, 8)}-${ms.slice(8)}-7${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
};

const list = new Trend('route_listGossip', true);
const feed = new Trend('route_getFeed_withGossip', true);
const react = new Trend('route_reactGossip', true);
const precheck = new Trend('route_precheckGossip', true);
const create = new Trend('route_createGossipPost', true);
const errors = new Counter('http_errors');
let shown = 0;
const why = (name, res) => {
  // Status and error code only: never a post or a person.
  if (shown++ < 8) console.error(`${name}: ${res.status} ${String(res.body).slice(0, 80)}`);
};

export const options = {
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'avg', 'max', 'count'],
  scenarios: {
    prime: {
      executor: 'shared-iterations',
      exec: 'prime',
      vus: 20,
      iterations: N,
      maxDuration: '5m',
    },
    read: {
      executor: 'constant-arrival-rate',
      exec: 'read',
      rate: READ_PER_S,
      timeUnit: '1s',
      duration: `${DURATION_S}s`,
      startTime: '90s',
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
    reactions: {
      executor: 'constant-arrival-rate',
      exec: 'reactions',
      rate: Math.max(1, READ_PER_S / 2),
      timeUnit: '1s',
      duration: `${DURATION_S}s`,
      startTime: '90s',
      preAllocatedVUs: 10,
      maxVUs: 100,
    },
    writes: {
      executor: 'constant-arrival-rate',
      exec: 'writes',
      rate: 2,
      timeUnit: '1s',
      duration: `${DURATION_S}s`,
      startTime: '90s',
      preAllocatedVUs: 10,
      maxVUs: 50,
    },
  },
  thresholds: {
    route_listGossip: ['p(95)<500'],
    route_getFeed_withGossip: ['p(95)<500'],
    route_reactGossip: ['p(95)<500'],
    route_precheckGossip: ['p(95)<500'],
    route_createGossipPost: ['p(95)<800'],
    http_errors: ['count<1'],
  },
};

const SAMPLES = [
  'The canteen queue was unreal today, whoever invented the second counter deserves a medal',
  'Anyone else think the library wifi gets better after eleven at night, it is strangely quick then',
  'Exam week energy: three coffees, zero notes, full confidence that the paper will be easy this time',
  'The new lawn near the main gate looks great, hope people stop cutting across it for once',
];

export function prime() {
  const u = users[exec.scenario.iterationInTest % N];
  const res = http.post(
    `${BASE}/v1/me/consents/gossip`,
    JSON.stringify({ textVersion: __ENV.CONSENT_VERSION || '2026-12-gossip-draft-1' }),
    { headers: { ...auth(u).headers, 'idempotency-key': uuid() } },
  );
  if (!check(res, { 'consent 200': (r) => r.status === 200 })) (why('consent', res), errors.add(1));
}

export function read() {
  const u = users[Math.floor(Math.random() * N)];
  const a = http.get(`${BASE}/v1/gossip`, auth(u));
  list.add(a.timings.duration);
  if (!check(a, { 'list 200': (r) => r.status === 200 })) return (why('list', a), errors.add(1));
  const b = http.get(`${BASE}/v1/feed`, auth(u));
  feed.add(b.timings.duration);
  if (!check(b, { 'feed 200': (r) => r.status === 200 })) (why('feed', b), errors.add(1));
}

export function reactions() {
  const u = users[Math.floor(Math.random() * N)];
  const items = http.get(`${BASE}/v1/gossip`, auth(u)).json('items') || [];
  if (items.length === 0) return;
  const target = items[Math.floor(Math.random() * items.length)];
  const res = http.put(
    `${BASE}/v1/gossip/posts/${target.id}/reaction`,
    JSON.stringify({
      reaction: ['laugh', 'fire', 'wow', 'coffee', 'eyes'][Math.floor(Math.random() * 5)],
    }),
    auth(u),
  );
  react.add(res.timings.duration);
  if (!check(res, { 'react 200': (r) => r.status === 200 })) (why('react', res), errors.add(1));
}

export function writes() {
  const u = users[exec.scenario.iterationInTest % N];
  const text = SAMPLES[exec.scenario.iterationInTest % SAMPLES.length];
  const p = http.put(`${BASE}/v1/gossip/precheck`, JSON.stringify({ body: text }), auth(u));
  precheck.add(p.timings.duration);
  if (!check(p, { 'precheck 200': (r) => r.status === 200 }))
    return (why('precheck', p), errors.add(1));
  const nick = http.get(`${BASE}/v1/gossip/nicknames`, auth(u)).json('items') || [];
  const res = http.post(
    `${BASE}/v1/gossip/posts`,
    JSON.stringify({ postId: uuid7(), nickname: nick[0], body: text }),
    auth(u),
  );
  create.add(res.timings.duration);
  if (!check(res, { 'post 200': (r) => r.status === 200 })) (why('post', res), errors.add(1));
}

export function handleSummary(data) {
  return { [`/out/gossip-${__ENV.MODE || 'run'}.json`]: JSON.stringify(data, null, 2) };
}
