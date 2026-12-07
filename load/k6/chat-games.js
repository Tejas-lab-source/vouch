// k6 run -e BASE_URL=http://127.0.0.1:3000 -e PAIRS=load/out/game-pairs.json load/k6/chat-games.js
// Phase 22: two matched people play a Would You Rather game over the REST fallbacks (invite,
// accept, answer until done). Target: p95 < 500 ms for each action (ADR 0102). Needs
// CHAT_GAMES_ENABLED=true, a high CHAT_GAMES_INVITES_PER_DAY and CHAT_GAMES_ACTIONS_PER_MINUTE
// for the run, and a file of matched pairs: [{ "conversationId": "...", "a": "<token>", "b": "<token>" }].
// NOT RUN in the Phase 22 environment (k6 is not installable there); the in-process measurement in
// apps/api/test/modules/chat/games-perf.integration.test.js is what the report quotes.
import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const pairs = JSON.parse(open(__ENV.PAIRS || '../out/game-pairs.json'));
const actionMs = new Trend('game_action_ms', true);

export const options = {
  scenarios: {
    play: {
      executor: 'constant-arrival-rate',
      rate: 10,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 30,
      exec: 'play',
    },
  },
  thresholds: { game_action_ms: ['p(95)<500'], http_req_failed: ['rate<0.01'] },
};

/** @param {string} token */
const headers = (token) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
  'idempotency-key': crypto.randomUUID(),
  'x-app-version': '1.0.0',
});

/** @param {string} path @param {string} token @param {unknown} [body] */
function post(path, token, body) {
  const res = http.post(`${__ENV.BASE_URL}${path}`, body ? JSON.stringify(body) : null, {
    headers: headers(token),
    tags: { name: path.replace(/[0-9a-f-]{36}/g, ':id') },
  });
  actionMs.add(res.timings.duration);
  check(res, { ok: (r) => r.status === 200 });
  return res;
}

export function play() {
  const pair = pairs[Math.floor(Math.random() * pairs.length)];
  const base = `/v1/conversations/${pair.conversationId}/game`;
  post(`${base}/invite`, pair.a, { game: 'would_you_rather' });
  let view = post(`${base}/accept`, pair.b).json('game');
  for (let guard = 0; view && !view.done && guard < 40; guard += 1) {
    for (const token of [pair.a, pair.b]) {
      const res = post(`${base}/action`, token, { type: 'answer', value: 0 });
      view = res.json('game') || view;
    }
  }
  if (view && !view.done) post(`${base}/end`, pair.a);
}
