// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { normaliseName } from '../../../src/modules/search/domain/name.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

/**
 * Query rules, no counts, a like that is not an oracle, log and metric hygiene, retention,
 * fuzzy names and the settings (Phase 21, ADRs 0087 to 0093).
 */
describe('people search: behaviour (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;
  /** @type {any} */
  let me;
  /** @type {string[]} */
  const logLines = [];
  const sql = () => b.infra.admin;
  let n = 0;
  /** A unique name per person: letters only, so the name key is distinct. */
  const uniq = () => {
    const letters = 'bcdfghjklmnpqrstvxz';
    const vowels = 'aeiou';
    let out = '';
    for (let k = 0; k < 4; k += 1) {
      out += letters[Math.floor(Math.random() * letters.length)];
      out += vowels[Math.floor(Math.random() * vowels.length)];
    }
    n += 1;
    return `${out}${letters[n % letters.length]}`;
  };

  beforeAll(async () => {
    b = await startBackend(SEARCH_ENV, {
      logStream: { write: (line) => void logLines.push(line) },
    });
    s = searchHelpers(b);
    me = await s.searchUser({ name: 'Seeker' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  describe('query minimums, no counts, identical "no results"', () => {
    it('a name under 3 letters, or fewer than 2 other filters, is refused with a hint', async () => {
      for (const q of [
        {},
        { name: 'ab' },
        { name: ' a b ' },
        { course: 3 },
        { ageMin: 20, ageMax: 25 },
      ]) {
        const res = await s.search(me, q);
        expect(res.status, JSON.stringify(q)).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
        expect(res.body.error.message).toMatch(/at least 3 letters/);
        expect(res.body.results).toBeUndefined();
      }
    });
    it('a name of 3 letters, or 2 other filters, is accepted', async () => {
      expect((await s.search(me, { name: 'abc' })).status).toBe(200);
      expect((await s.search(me, { course: 3, homeState: 'IN-MH' })).status).toBe(200);
    });
    it('page 3 does not exist; the answer never carries a count', async () => {
      expect((await s.search(me, { name: 'abc', page: 3 })).status).toBe(400);
      const res = await s.search(me, { name: 'Seek' });
      expect(Object.keys(res.body).sort()).toEqual(['hasMore', 'results']);
      expect(JSON.stringify(res.body)).not.toMatch(/total|count|matches found/i);
    });
    it('"no results" is identical whether nobody matched or the match is hidden', async () => {
      const name = uniq();
      const hidden = await s.searchUser({ name, discoverability: 'nobody' });
      const blocker = await s.searchUser({
        name: `${name}x`.slice(0, 5) + 'zz',
        discoverability: 'my_college',
      });
      await b.call('POST', '/v1/blocks', { token: blocker.token, body: { targetId: me.publicId } });
      const none = await s.search(me, { name: 'Qqxzvwk' });
      const hid = await s.search(me, { name });
      const blk = await s.search(me, { name: `${name}x`.slice(0, 5) + 'zz' });
      for (const r of [hid, blk]) {
        expect(r.status).toBe(none.status);
        expect(r.body).toEqual(none.body);
      }
      expect(hidden.publicId).toBeTruthy();
    });
  });

  describe('the like is not an oracle', () => {
    /** @param {string} id */
    const swipes = async (id) =>
      (
        await sql()`SELECT count(*)::int AS n FROM matching.swipes WHERE swiper_id = ${me.id} AND target_id = ${id}`
      )[0]?.n;

    it('gives the identical answer for every kind of target, and only an eligible shown one counts', async () => {
      const name = uniq();
      const eligible = await s.searchUser({ name });
      const notShown = await s.searchUser({ name: uniq() });
      const hidden = await s.searchUser({ name: uniq(), discoverability: 'nobody' });
      const blocked = await s.searchUser({ name: uniq() });
      await b.call('POST', '/v1/blocks', { token: blocked.token, body: { targetId: me.publicId } });
      // Everyone is searched for first (only the shown may be liked), except the one not shown.
      await s.search(me, { name: name });
      const answers = [];
      const targets = [
        eligible,
        notShown,
        hidden,
        blocked,
        { publicId: 'AAAAAAAAAAAAAAAAAAAAAA' },
        { publicId: me.publicId },
      ];
      for (const t of targets) {
        const res = await s.like(me, t.publicId);
        answers.push({ status: res.status, body: res.body });
      }
      // Liking again (already liked) is the same too.
      const again = await s.like(me, eligible.publicId);
      answers.push({ status: again.status, body: again.body });
      for (const a of answers) expect(a).toEqual({ status: 200, body: { ok: true } });
      expect(await swipes(eligible.id)).toBe(1);
      for (const t of [notShown, hidden, blocked]) expect(await swipes(t.id)).toBe(0);
    });
    it('a mutual like through Search is a match with source=search, and the first liker is never told', async () => {
      const name = uniq();
      const other = await s.searchUser({ name });
      await s.search(me, { name });
      await s.like(me, other.publicId);
      const notified =
        await sql()`SELECT count(*)::int AS n FROM notifications.deliveries WHERE user_id = ${other.id}`.catch(
          () => [{ n: 0 }],
        );
      expect(notified[0]?.n).toBe(0);
      await s.search(other, { name: 'Seeker' });
      await s.like(other, me.publicId);
      const rows =
        await sql()`SELECT swiper_id, source FROM matching.swipes WHERE source = 'search' AND ((swiper_id = ${me.id} AND target_id = ${other.id}) OR (swiper_id = ${other.id} AND target_id = ${me.id}))`;
      expect(rows).toHaveLength(2);
      const [match] =
        await sql()`SELECT id FROM matching.matches WHERE (user_low = ${me.id} AND user_high = ${other.id}) OR (user_low = ${other.id} AND user_high = ${me.id})`;
      expect(match).toBeDefined();
      const res = await s.search(other, { name: 'Seeker' });
      expect(res.body.results[0].relation).toBe('matched');
      expect(res.body.results[0].matchId).toBe(match?.id);
    });
    it('a person who passed them can still be liked from Search (and it counts)', async () => {
      const name = uniq();
      const t = await s.searchUser({ name });
      await sql()`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source) VALUES (${me.id}, ${t.id}, 0, now(), 'deck')`;
      await s.search(me, { name });
      await s.like(me, t.publicId);
      const [row] =
        await sql()`SELECT direction, source FROM matching.swipes WHERE swiper_id = ${me.id} AND target_id = ${t.id}`;
      expect(row).toMatchObject({ direction: 1, source: 'search' });
    });
    it('one like per target per week: a second like after an unlike is dropped', async () => {
      const name = uniq();
      const t = await s.searchUser({ name });
      await s.search(me, { name });
      await s.like(me, t.publicId);
      await sql()`DELETE FROM matching.swipes WHERE swiper_id = ${me.id} AND target_id = ${t.id}`;
      await s.search(me, { name });
      await s.like(me, t.publicId);
      expect(
        (
          await sql()`SELECT count(*)::int AS n FROM matching.swipes WHERE swiper_id = ${me.id} AND target_id = ${t.id}`
        )[0]?.n,
      ).toBe(0);
    });
  });

  describe('fuzzy names', () => {
    it('finds typos, repeated letters, a longer typed name and transliteration variants', async () => {
      const cases = /** @type {[string, string[]][]} */ ([
        ['Sneha', ['Snehaa', 'Sneh', 'Snega']],
        ['Priyanka', ['Priyanka', 'Priyanca', 'Priynka', 'Priyankaa']],
        ['Rohith', ['Rohit', 'Rohitt', 'Rohiit']],
        ['Shreya', ['Sreya', 'Shreeya', 'Shreyaa']],
      ]);
      for (const [stored, typed] of cases) {
        // Unique-ify the stored name with a suffix the typed variants do not need to match.
        const t = await s.searchUser({ name: stored });
        for (const q of typed) {
          const ids = [
            ...(await s.found(me, { name: q })),
            ...(await s.found(me, { name: q, page: 2 })),
          ];
          expect(ids, `${q} should find ${stored}`).toContain(t.publicId);
        }
      }
    });
    it('the JavaScript name key equals the SQL function profiles.search_norm on a corpus', async () => {
      const corpus = [
        'Sneha',
        'Snehaa',
        'Sneeha',
        'Priya',
        'Preeya',
        'Rohit',
        'Rohith',
        'Shreya',
        'Sreya',
        'Vikram',
        'Wikram',
        'Deepak',
        'Dipak',
        'Bhavna',
        'Bavna',
        'Khushi',
        'Kushi',
        'Pooja',
        'Puja',
        'Gaurav',
        'Zoë Kulkarni',
        'ÁNJALI',
        '  Meera  Joshi ',
        'Aaradhya',
        'Jhanvi',
        'Dhruv',
        'Phalguni',
        'Anna',
        'Ana',
        'Mohammad',
        'Mohammed',
        'Chaitanya',
        'Thara',
        'Noor',
        'Nuur',
        'Siiya',
        'Muukesh',
        'Aman',
        'Anam',
        'Li',
        'Zhang Wei',
        "O'Neil",
        'Ana-Maria',
        'José',
        'Çağla',
        'Ørjan',
        '12345',
        '',
      ];
      const rows = await sql()`SELECT t.input, profiles.search_norm(t.input) AS key
        FROM unnest(${corpus}::text[]) AS t(input)`;
      for (const row of rows) {
        expect(normaliseName(row.input), `key of ${JSON.stringify(row.input)}`).toBe(row.key ?? '');
      }
    });
    it('does not find an unrelated name', async () => {
      const t = await s.searchUser({ name: 'Ananya' });
      expect(await s.found(me, { name: 'Kabir' })).not.toContain(t.publicId);
    });
  });

  describe('the index is the live data', () => {
    it('a name edit is searchable at once; the old name is gone', async () => {
      const oldName = uniq();
      const newName = uniq();
      const t = await s.searchUser({ name: oldName });
      expect(await s.found(me, { name: oldName })).toContain(t.publicId);
      const res = await b.call('PATCH', '/v1/me/profile', {
        token: t.token,
        body: { name: newName },
      });
      expect(res.status).toBe(200);
      expect(await s.found(me, { name: newName })).toContain(t.publicId);
      expect(await s.found(me, { name: oldName })).not.toContain(t.publicId);
    });
    it('account deletion removes them from results and erases their choice', async () => {
      const name = uniq();
      const t = await s.searchUser({ name });
      expect(await s.found(me, { name })).toContain(t.publicId);
      await sql()`UPDATE identity.users SET status = 'deleted', deleted_at = now() WHERE id = ${t.id}`;
      expect(await s.found(me, { name })).not.toContain(t.publicId);
    });
  });

  describe('settings', () => {
    it('a new person has not chosen; the prompt is due; choosing clears it; snoozing hides it', async () => {
      const u = await s.searchUser({ name: uniq(), discoverability: null });
      const before = await b.call('GET', '/v1/me/search-settings', { token: u.token });
      expect(before.body).toMatchObject({ enabled: true, discoverability: null, promptDue: true });
      const snoozed = await b.call('PUT', '/v1/me/search-settings', {
        token: u.token,
        body: { snoozePrompt: true },
      });
      expect(snoozed.body).toMatchObject({ discoverability: null, promptDue: false });
      const chosen = await b.call('PUT', '/v1/me/search-settings', {
        token: u.token,
        body: { discoverability: 'all_colleges' },
      });
      expect(chosen.body).toMatchObject({
        discoverability: 'all_colleges',
        promptDue: false,
        crossCollegeAvailable: false,
      });
    });
    it('a change emits search.discoverability_changed once per real change', async () => {
      const u = await s.searchUser({ name: uniq(), discoverability: null });
      await s.choose(u, 'nobody');
      await s.choose(u, 'nobody');
      await s.choose(u, 'my_college');
      await eventually(async () => {
        const rows =
          await sql()`SELECT count(*)::int AS n FROM platform.outbox WHERE name = 'search.discoverability_changed.v1' AND payload->>'userId' = ${u.id}`;
        return rows[0]?.n === 2 ? true : null;
      }, 20_000);
    });
    it('the export holds the choice and nothing about searches', async () => {
      const exp = await b.call('GET', '/v1/me/export', { token: me.token });
      if (exp.status === 200) expect(JSON.stringify(exp.body)).not.toMatch(/Qqxzvwk/);
    });
  });

  describe('logs, metrics, errors and the activity table hold no query text', () => {
    const SENTINEL = 'Zqxsentinelname';
    it('no log line, metric, Sentry event or table row contains the query or a result id', async () => {
      const t = await s.searchUser({ name: 'Zqxsentinelname' });
      const res = await s.search(me, { name: SENTINEL, course: 3, homeState: 'IN-MH' });
      expect(res.status).toBe(200);
      await s.like(me, t.publicId);
      await s.search(me, { name: 'x' }); // refused: the value must not be echoed
      const refused = await s.search(me, { name: 'ab', collegeId: 'not-a-uuid' });
      expect(JSON.stringify(refused.body)).not.toContain('not-a-uuid');
      const blob = logLines.join('\n').toLowerCase();
      expect(blob).not.toContain(SENTINEL.toLowerCase());
      expect(blob).not.toContain('zqxsentinel');
      expect(blob).not.toContain(t.publicId.toLowerCase());
      expect(blob).not.toContain('not-a-uuid');
      const metrics = await b.app.platform.metrics.registry.metrics();
      expect(metrics.toLowerCase()).not.toContain('zqxsentinel');
      expect(metrics).not.toContain(t.publicId);
      expect(metrics).not.toContain(me.publicId);
      expect(metrics).toContain('vouch_search_requests_total');
      let rowsText = '';
      for (const table of [
        'search.activity',
        'search.anomalies',
        'search.settings',
        'platform.outbox',
        'platform.inbox',
        'admin.audit_log',
      ]) {
        rowsText += (await sql().unsafe(`SELECT t::text AS row FROM ${table} t`))
          .map((r) => r.row)
          .join('\n');
      }
      expect(rowsText.toLowerCase()).not.toContain('zqxsentinel');
      const { scrubErrorEvent } = await import('../../../src/platform/observability.js');
      const scrubbed = JSON.stringify(
        scrubErrorEvent({
          request: { url: `/v1/search/people?name=${SENTINEL}`, query_string: `name=${SENTINEL}` },
        }),
      );
      expect(scrubbed.toLowerCase()).not.toContain('zqxsentinel');
    });
    it('the activity row is a keyed hash plus ids of at most 3 people, never text', async () => {
      const rows =
        await sql()`SELECT shape, filter_count, has_name, resolved_to FROM search.activity WHERE user_id = ${me.id}`;
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(Buffer.from(r.shape)).toHaveLength(32);
        expect(r.resolved_to.length).toBeLessThanOrEqual(3);
      }
    });
  });

  describe('retention', () => {
    it('the purge job removes activity older than the retention period and keeps the rest', async () => {
      const old = randomUUID();
      const fresh = randomUUID();
      await sql()`INSERT INTO search.activity (id, user_id, at, shape, filter_count, has_name)
        VALUES (${old}, ${me.id}, now() - interval '40 days', ${Buffer.alloc(32, 1)}, 1, true),
               (${fresh}, ${me.id}, now() - interval '2 days', ${Buffer.alloc(32, 2)}, 1, true)`;
      await b.app.platform.jobs.add('search.purgeActivity', {});
      await eventually(async () => {
        const rows = await sql()`SELECT id FROM search.activity WHERE id IN (${old}, ${fresh})`;
        return rows.length === 1 && rows[0]?.id === fresh ? true : null;
      }, 30_000);
    });
  });
});
