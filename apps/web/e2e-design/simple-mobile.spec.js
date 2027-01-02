// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { BASE, onboard } from '../e2e/flows.js';
import { codeAfter, codeCount } from '../e2e/stack.js';

/**
 * Phase 33, Stage 8: the mobile app's new screens (Expo web export, phone size), with every new
 * flag on: the simple profile steps, the three tabs, the opening countdown and the waitlist.
 * Run with `playwright test -c playwright.design.config.js simple-mobile`.
 */
const SHOTS = new URL('../../../docs/phases/assets/phase33/', import.meta.url);
const MOBILE = () => /** @type {string} */ (process.env.E2E_MOBILE_URL);
const PHONE = { width: 390, height: 844 };
const NEW_FLAGS = [
  'onboarding.simple.v1',
  'nav.simple.v1',
  'chat.starters.v1',
  'likes.target.v1',
  'swipe.undo.v1',
  'launch.waitlist.v1',
];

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

/** @param {boolean} on */
async function setNewFlags(on) {
  await withDb(async (sql) => {
    for (const key of NEW_FLAGS) {
      await sql`INSERT INTO platform.feature_flags (key, enabled, rules)
        VALUES (${key}, ${on}, '[]')
        ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 32_000));
}

/** Signs in on the mobile app with the emailed code. @param {import('@playwright/test').Page} me @param {string} email */
async function mobileSignIn(me, email) {
  await me.goto('/');
  const start = me.getByRole('button', { name: /Get started|I already have an account/ }).first();
  const field = me.getByLabel('College email', { exact: true });
  await expect(start.or(field).first()).toBeVisible({ timeout: 60_000 });
  if (await start.isVisible()) await start.click();
  await field.fill(email);
  const before = await codeCount();
  await me.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(() => codeAfter(before), { timeout: 15_000 }).not.toBeNull();
  await me.getByLabel('Six-digit code', { exact: true }).fill(String(await codeAfter(before)));
  await me.getByRole('button', { name: 'Continue', exact: true }).click();
}

/** Taps a choice, whichever way the screen shows it (radio, checkbox or button). @param {import('@playwright/test').Page} me @param {string} name */
async function tap(me, name) {
  const choice = me
    .getByRole('radio', { name, exact: true })
    .or(me.getByRole('checkbox', { name, exact: true }))
    .or(me.getByRole('button', { name, exact: true }))
    .first();
  await expect(choice).toBeVisible({ timeout: 30_000 });
  await choice.click({ timeout: 15_000 });
}

/** @param {import('@playwright/test').Page} me @param {string} name */
const shot = (me, name) =>
  me.screenshot({ path: new URL(`mobile-${name}.png`, SHOTS).pathname, fullPage: false });

test('mobile: the new screens with every new flag on', async ({ browser }) => {
  test.skip(!MOBILE(), 'needs the mobile web export (design config)');
  test.setTimeout(900_000);
  await setNewFlags(false);
  // An active account, made on the web with the flags off (an existing member).
  const member = await onboard(browser, {
    name: `Mobile${Date.now() % 100000}`,
    gender: 'Woman',
    seeking: 'Man',
  });
  await member.context.close();
  // A new account that has only done the first sign-in details (on the web).
  const fresh = `e2e-s8-mobilenew-${Date.now()}@northfield.example.edu`;
  {
    const ctx = await browser.newContext({ baseURL: BASE() });
    const page = await ctx.newPage();
    await page.goto('/sign-in');
    await page.getByRole('textbox', { name: 'College email' }).fill(fresh);
    const before = await codeCount();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
    await page
      .getByRole('textbox', { name: 'Six-digit code' })
      .fill(String(await codeAfter(before)));
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Date of birth').fill('1990-04-12');
    await page.getByLabel(/I agree to the privacy notice/).check();
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    await ctx.close();
  }
  await setNewFlags(true);
  try {
    const context = await browser.newContext({
      baseURL: MOBILE(),
      viewport: PHONE,
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    // The simple profile steps, resumed on the phone.
    const me = await context.newPage();
    await mobileSignIn(me, fresh);
    await expect(me.getByText('About you').first()).toBeVisible({ timeout: 30_000 });
    await shot(me, 'simple-step1-about');
    const first = me.getByLabel('First name', { exact: true });
    if (await first.count()) await first.fill('Riya');
    await tap(me, 'Woman');
    await me.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(me.getByText('Who would you like to meet?').first()).toBeVisible({
      timeout: 20_000,
    });
    await shot(me, 'simple-step2-match');
    await tap(me, 'Man');
    await tap(me, 'A long-term relationship');
    await me.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(me.getByText('Add your photos').first()).toBeVisible({ timeout: 20_000 });
    await shot(me, 'simple-step3-photos');
    await context.close();

    // An existing member: three tabs, then the opening countdown.
    const ctx2 = await browser.newContext({
      baseURL: MOBILE(),
      viewport: PHONE,
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const m2 = await ctx2.newPage();
    await mobileSignIn(m2, member.email);
    await expect(m2.getByText('Discover', { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    });
    await m2.waitForTimeout(2500);
    await shot(m2, 'three-tabs-discover');
    const collegeId = await withDb(
      (sql) =>
        sql`SELECT p.college_id AS "collegeId" FROM profiles.profiles p WHERE p.name LIKE 'Mobile%' ORDER BY p.created_at DESC LIMIT 1`,
    ).then((rows) => rows[0].collegeId);
    await withDb(
      (sql) => sql`INSERT INTO platform.college_openings (college_id, opens_at)
        VALUES (${collegeId}, ${new Date(Date.now() + 2 * 86_400_000 + 7 * 3_600_000)})
        ON CONFLICT (college_id) DO UPDATE SET opens_at = EXCLUDED.opens_at`,
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 32_000));
      await m2.reload();
      await expect(m2.getByText('Finish my profile').first()).toBeVisible({ timeout: 60_000 });
      await shot(m2, 'opening-countdown');
    } finally {
      await withDb(
        (sql) => sql`DELETE FROM platform.college_openings WHERE college_id = ${collegeId}`,
      );
    }
    await ctx2.close();

    // The waitlist after an email from a college not on Vouch yet.
    const ctx3 = await browser.newContext({
      baseURL: MOBILE(),
      viewport: PHONE,
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const m3 = await ctx3.newPage();
    await m3.goto('/');
    const start = m3.getByRole('button', { name: /Get started|I already have an account/ }).first();
    const field = m3.getByLabel('College email', { exact: true });
    await expect(start.or(field).first()).toBeVisible({ timeout: 60_000 });
    if (await start.isVisible()) await start.click();
    await field.fill('someone@not-on-vouch.example.org');
    await m3.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(m3.getByText('Join the waitlist').first()).toBeVisible({ timeout: 20_000 });
    await shot(m3, 'waitlist');
    await ctx3.close();
  } finally {
    await setNewFlags(false);
  }
});
