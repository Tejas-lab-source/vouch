// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { BASE, makeJpeg } from './flows.js';
import { codeAfter, codeCount } from './stack.js';

/** Runs SQL in the stack's database (the API package owns the driver). @param {(sql: any) => Promise<any>} fn */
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

/**
 * The stored flag overrides FACE_SIGNUP_ENABLED (correction A1). Flags are cached for 30 s, so a
 * change needs that long to reach every reader. @param {boolean} on
 */
async function setFlag(on) {
  await withDb(
    (sql) => sql`INSERT INTO platform.feature_flags (key, enabled, rules)
      VALUES ('auth.face_signup.v1', ${on}, '[]')
      ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
  );
  await new Promise((resolve) => setTimeout(resolve, 32_000));
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test.afterAll(async () => {
  await setFlag(false);
});

/**
 * Phase 30 (ADR 0138): a student without a college email joins with phone + face. The phone
 * comes first (SMS code → ticket), then any email (email code), the details with the separate
 * biometric consent, the reference photo and the live check (development provider). The account
 * becomes active and goes to onboarding; it shows "Face verified", never a college.
 */
test('Phase 30: phone first, any email, details, reference photo, live check, active', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  await setFlag(true);
  const context = await browser.newContext({ baseURL: BASE() });
  const page = await context.newPage();
  const email = `e2e-face-${Date.now()}@personal.example.com`;
  // A fresh Indian mobile number for this run (one account per phone).
  const mobile = `9${String(Date.now()).slice(-9)}`;

  await page.goto('/sign-in');
  // Decision 4: the old student-ID-first entry is hidden while face sign-up is available.
  await expect(
    page.getByRole('button', { name: 'No college email? Sign up with your student ID' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'No college email? Sign up with your phone' }).click();

  // The short notice comes before the phone number is asked for.
  await page.getByRole('button', { name: 'I understand, continue' }).click();
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile);
  let before = await codeCount();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: /Code from the SMS/ })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();

  // Any email, checked with a code.
  await expect(page.getByRole('heading', { name: 'Your email' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Personal email' }).fill(email);
  before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();

  // Details, with the separate biometric consent.
  await page.getByLabel('First name').fill('Meera');
  await page.getByLabel('Date of birth').fill('2004-05-17');
  await page.getByLabel('Your college').selectOption({ index: 1 });
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByLabel(/I agree to a short live face check/).check();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Create my account' }).click();

  // Reference photo (the phone is already verified, so that step is skipped).
  await expect(page.getByRole('heading', { name: 'A clear photo of your face' })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByLabel('Reference photo').setInputFiles({
    name: 'me.jpg',
    mimeType: 'image/jpeg',
    buffer: await makeJpeg(page, 20),
  });
  await page.getByRole('button', { name: 'Continue' }).click();

  // The live check (development provider: the outcome is chosen).
  await expect(page.getByRole('heading', { name: 'A short live face check' })).toBeVisible();
  await page.getByRole('button', { name: 'Start the face check' }).click();
  await page.getByRole('button', { name: 'Simulate a passed check' }).click();

  // Active: no student-ID step, no waiting for review; onboarding starts.
  await expect(page.getByRole('heading', { name: 'Your student ID' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

  // The account is a face account on the server: active, phone verified, no college confirmed.
  const rows = await withDb(
    (sql) => sql`SELECT u.status, u.verification_method
      FROM identity.users u
      WHERE u.created_at > now() - interval '10 minutes'
      ORDER BY u.created_at DESC LIMIT 1`,
  );
  expect(rows[0]).toMatchObject({ status: 'active', verification_method: 'face' });
  await context.close();
});

/** The college-email route is unchanged while face sign-up is on. */
test('Phase 30: the college-email sign-in still works with face sign-up on', async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: BASE() });
  const page = await context.newPage();
  const email = `e2e-face-college-${Date.now()}@northfield.example.edu`;
  await page.goto('/sign-in');
  await page.getByRole('textbox', { name: 'College email' }).fill(email);
  const before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Date of birth')).toBeVisible();
  // No biometric consent on the college route.
  await expect(page.getByLabel(/I agree to a short live face check/)).toHaveCount(0);
  await context.close();
});
