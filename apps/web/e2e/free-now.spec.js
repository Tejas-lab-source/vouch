// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { onboard, openChat } from './flows.js';

/**
 * Phase 34: Free now and Meet here, end to end in the browser, with screenshots of every new
 * screen in light and dark. The campus and its places are the MADE-UP demo campus of
 * `scripts/meet-dev-seed.js` (not a real place).
 */
test.describe.configure({ timeout: 420_000 });

const SHOTS = new URL('../../../docs/phases/assets/phase34/', import.meta.url);
const FLAGS = ['free_now.v1', 'meet_here.v1'];

/** @param {(sql: any) => Promise<any>} fn */
async function withDb(fn) {
  const require = createRequire(new URL('../../api/package.json', import.meta.url));
  const { default: postgres } = await import(require.resolve('postgres'));
  const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Sets the two flags and drops the API's flag cache. @param {boolean} on */
async function setFlags(on) {
  await withDb(async (sql) => {
    for (const key of FLAGS) {
      await sql`INSERT INTO platform.feature_flags (key, enabled, rules)
        VALUES (${key}, ${on}, '[]')
        ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    }
  });
  const require = createRequire(new URL('../../api/package.json', import.meta.url));
  const { Redis } = await import(require.resolve('ioredis'));
  const redis = new Redis(/** @type {string} */ (process.env.E2E_REDIS_URL), {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
  });
  try {
    await redis.connect();
    await redis.del('platform:flags');
  } finally {
    redis.disconnect();
  }
}

/**
 * The MADE-UP demo campus and places of `apps/api/scripts/meet-dev-seed.js` (copied here: the web
 * tests do not import API code). The id is the one `campus-maps/demo.svg` is listed under.
 */
const DEMO_CAMPUS_ID = '01936f3e-0000-7000-8000-00000000c0de';
const DEMO_PLACES = [
  ['Demo Canteen', 'By the blue door', 'food', 28, 36],
  ['Demo Library', 'Front steps', 'library', 66, 30],
  ['Demo Main Gate', 'Under the arch', 'gate', 50, 84],
  ['Demo Lawn', 'Near the fountain', 'garden', 46, 56],
];

/** @param {any} sql @param {string} collegeId */
async function addDemoCampus(sql, collegeId) {
  await sql`INSERT INTO platform.campuses (id, college_id, name, slug)
    VALUES (${DEMO_CAMPUS_ID}, ${collegeId}, 'Demo campus (fake)', 'demo-campus-fake')
    ON CONFLICT (id) DO NOTHING`;
  for (const [i, [name, spot, icon, x, y]] of DEMO_PLACES.entries()) {
    const id = `01936f3e-0000-7000-8000-00000000c0${(0xd1 + i).toString(16)}`;
    await sql`INSERT INTO chat.meet_places
      (id, campus_id, name, note, spot, icon, pin_x, pin_y, position, active, created_at, updated_at)
      VALUES (${id}, ${DEMO_CAMPUS_ID}, ${name}, 'Made-up place', ${spot}, ${icon}, ${x}, ${y},
              ${i}, true, now(), now())
      ON CONFLICT (id) DO NOTHING`;
  }
}

/**
 * Removes the made-up campus again, so later tests meet a college without campuses (as before).
 * @param {any} sql
 */
async function removeDemoCampus(sql) {
  await sql`DELETE FROM chat.meet_plans p USING chat.meet_places l
    WHERE l.id = p.place_id AND l.campus_id = ${DEMO_CAMPUS_ID}`;
  await sql`DELETE FROM chat.meet_places WHERE campus_id = ${DEMO_CAMPUS_ID}`;
  await sql`DELETE FROM matching.free_sessions WHERE campus_id = ${DEMO_CAMPUS_ID}`;
  await sql`UPDATE identity.users SET campus_id = NULL WHERE campus_id = ${DEMO_CAMPUS_ID}`;
  await sql`DELETE FROM platform.campuses WHERE id = ${DEMO_CAMPUS_ID}`;
}

test.afterAll(async () => {
  await withDb(removeDemoCampus);
  await setFlags(false);
});

/** Puts these people on the made-up demo campus. @param {string[]} names */
async function toDemoCampus(names) {
  await withDb(async (sql) => {
    // The newest account with each name: the seed and other tests may use the same first names.
    const rows = await sql`SELECT DISTINCT ON (p.name) u.id, u.college_id FROM identity.users u
      JOIN profiles.profiles p ON p.user_id = u.id WHERE p.name = ANY (${names})
      ORDER BY p.name, u.created_at DESC`;
    await addDemoCampus(sql, rows[0].college_id);
    for (const r of rows) {
      await sql`UPDATE identity.users SET campus_id = ${DEMO_CAMPUS_ID} WHERE id = ${r.id}`;
    }
  });
}

/**
 * Light and dark screenshots of the page as it is now. A theme switch re-renders the app, which
 * closes an open dialog: `reopen` opens it again before each screenshot.
 * @param {import('@playwright/test').Page} page @param {string} name
 * @param {() => Promise<void>} [reopen]
 */
async function shoot(page, name, reopen) {
  for (const [i, scheme] of /** @type {const} */ (['light', 'dark', 'light']).entries()) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(300);
    if (reopen && !(await page.locator('dialog[open]').count())) await reopen();
    if (i === 2) continue;
    await page.screenshot({ path: new URL(`${name}-${scheme}.png`, SHOTS).pathname });
  }
}

/**
 * A wave back is a normal match, so the usual "It's a match!" dialog shows; close it.
 * @param {import('@playwright/test').Page} page
 */
async function closeMatchDialog(page) {
  const dialog = page.getByRole('dialog', { name: /match/i });
  await dialog.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Close dialog' }).click();
}

/** @param {import('@playwright/test').Page} page */
async function openFreeNow(page) {
  await page.getByRole('link', { name: 'Discover', exact: true }).click();
  await page.getByTestId('discover-tab-free').click();
  await expect(page.getByTestId('free-now')).toBeVisible();
}

test('Free now and Meet here: flags off shows nothing; the whole flow with screenshots', async ({
  browser,
}) => {
  await setFlags(false);
  const asha = await onboard(browser, { name: 'Meher', gender: 'Woman', seeking: 'Man' });
  // Flags off: Discover has no Free now tab.
  await expect(asha.page.getByTestId('discover-tab-free')).toHaveCount(0);

  const men = [];
  for (const name of ['Vihaan', 'Ishaan', 'Yuvraj']) {
    men.push(await onboard(browser, { name, gender: 'Man', seeking: 'Woman' }));
  }
  for (const who of [asha, ...men]) who.page.setDefaultTimeout(20_000);
  await toDemoCampus(['Meher', 'Vihaan', 'Ishaan', 'Yuvraj']);
  await setFlags(true);
  for (const who of [asha, ...men]) await who.page.reload();

  // Screen 1: "Free right now?"
  await openFreeNow(asha.page);
  await expect(asha.page.getByRole('heading', { name: 'Free right now?' })).toBeVisible();
  await expect(asha.page.getByText('We never ask for your location.')).toBeVisible();
  expect(await seriousViolations(asha.page)).toEqual([]);
  await shoot(asha.page, 'free-now-start');
  await asha.page.getByRole('radio', { name: 'Chai' }).click();
  await asha.page.getByTestId('free-now-start').click();

  // Fewer than 3 free: the quiet screen, with no names and no number.
  await expect(asha.page.getByTestId('free-now-quiet')).toBeVisible();
  await expect(asha.page.getByTestId('free-now-bar')).toContainText("You're free for chai");
  const quietText = await asha.page.getByTestId('free-now').innerText();
  expect(quietText).not.toMatch(/Vihaan|Ishaan|Yuvraj|\b[12] (people|person)/);
  await shoot(asha.page, 'free-now-quiet');

  // Three men say they are free.
  const picks = ['Chai', 'Walk', 'Study'];
  for (const who of men) {
    await openFreeNow(who.page);
    await who.page.getByRole('radio', { name: picks.shift() }).click();
    await who.page.getByTestId('free-now-start').click();
    await expect(who.page.getByTestId('free-now-bar')).toBeVisible();
  }

  // Screen 2: "Also free now" (Refresh reads it again; no polling).
  await asha.page.getByTestId('free-now-refresh').click();
  await expect(asha.page.getByTestId('free-now-person')).toHaveCount(3, { timeout: 15_000 });
  await expect(asha.page.getByText(/^Chai until /).first()).toBeVisible();
  expect(await seriousViolations(asha.page)).toEqual([]);
  await shoot(asha.page, 'free-now-list');
  const arjunRow = asha.page.getByTestId('free-now-person').filter({ hasText: 'Vihaan' });
  await arjunRow.getByTestId('free-now-wave').click();
  await expect(arjunRow.getByRole('button', { name: 'Waved' })).toBeDisabled();

  // Screen 3: "Meher waved at you" (realtime refresh, or Refresh).
  const arjun = men[0];
  await expect(async () => {
    await arjun.page.getByTestId('free-now-refresh').click();
    await expect(arjun.page.getByTestId('free-now-wave-open')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await arjun.page.getByTestId('free-now-wave-open').click();
  await expect(arjun.page.getByTestId('free-now-incoming')).toBeVisible();
  await expect(arjun.page.getByText("Meher won't be told if you choose not now.")).toBeVisible();
  await shoot(arjun.page, 'free-now-incoming', () =>
    arjun.page.getByTestId('free-now-wave-open').click(),
  );
  await arjun.page.getByTestId('free-now-wave-back').click({ timeout: 15_000 });

  // Screen 4: the chat opens with "You both waved" and three ready lines.
  await expect(arjun.page.getByTestId('free-now-starters')).toBeVisible({ timeout: 15_000 });
  await expect(arjun.page.getByText('You both waved')).toBeVisible();
  await closeMatchDialog(arjun.page);
  await shoot(arjun.page, 'free-now-chat');
  await arjun.page.getByTestId('free-now-starters').getByRole('button').first().click();
  await expect(arjun.page.getByTestId('message').first()).toBeVisible();

  // Meet here: the picker (made-up demo map and places), the ask card, the plan.
  await arjun.page.getByTestId('meet-open').click();
  await expect(arjun.page.getByTestId('meet-picker')).toBeVisible();
  await expect(arjun.page.getByText('Only busy, public places are listed.')).toBeVisible();
  await shoot(arjun.page, 'meet-picker', () => arjun.page.getByTestId('meet-open').click());
  await arjun.page.getByRole('radio', { name: 'In 10 min' }).click();
  await arjun.page.getByTestId('meet-ask-send').click();

  await closeMatchDialog(asha.page);
  await openChat(asha.page, 'Vihaan');
  await expect(asha.page.getByTestId('meet-ask')).toBeVisible({ timeout: 15_000 });
  await expect(asha.page.getByText('Vihaan sees your answer, not your location.')).toBeVisible();
  await shoot(asha.page, 'meet-ask');
  await asha.page.getByTestId('meet-ok').click();
  await expect(asha.page.getByTestId('meet-plan')).toBeVisible();
  await asha.page.getByTestId('meet-status-next').click(); // I'm on my way
  await expect(asha.page.getByTestId('meet-my-status')).toHaveText('On the way');
  await expect(arjun.page.getByTestId('meet-their-status')).toHaveText('On the way', {
    timeout: 15_000,
  });
  await shoot(asha.page, 'meet-plan');
  await asha.page.getByTestId('meet-status-next').click(); // I'm here
  await arjun.page.getByTestId('meet-status-next').click(); // on my way
  await arjun.page.getByTestId('meet-status-next').click(); // here
  await expect(asha.page.getByText("You're both here")).toBeVisible({ timeout: 15_000 });
  await shoot(asha.page, 'meet-both-here');
  const everything = await asha.page.evaluate(() => globalThis.document.body.innerText);
  expect(everything).not.toMatch(/\b(km|metres|meters|nearby|near you)\b/i);

  // "I'm done" ends the hour at once.
  await openFreeNow(asha.page);
  await asha.page.getByTestId('free-now-done').click();
  await expect(asha.page.getByRole('heading', { name: 'Free right now?' })).toBeVisible();
  await setFlags(false);
});

/** RFC 4648 base32 → bytes. @param {string} text */
function base32(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of text) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

/** The current RFC 6238 code. @param {string} secret */
async function totp(secret) {
  const { createHmac } = await import('node:crypto');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 0x0f;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('Meet places admin panel lists the made-up demo places', async ({ browser }) => {
  await withDb(async (sql) => {
    const [college] = await sql`SELECT id FROM platform.colleges ORDER BY id LIMIT 1`;
    await addDemoCampus(sql, college.id);
  });
  const admin = JSON.parse(/** @type {string} */ (process.env.E2E_ADMIN));
  const staff = await browser.newContext({
    baseURL: process.env.E2E_ADMIN_URL,
    deviceScaleFactor: 2,
  });
  const page = await staff.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Staff email' }).fill(admin.email);
  await page.getByLabel('Password').fill(admin.password);
  await page
    .getByRole('textbox', { name: 'Authenticator code' })
    .fill(await totp(admin.totpSecret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Meet places' }).click();
  await page.getByRole('textbox', { name: 'Campus ID' }).fill(DEMO_CAMPUS_ID);
  await expect(page.getByText('Demo Canteen').first()).toBeVisible();
  await shoot(page, 'admin-meet-places');
  await staff.close();
});
