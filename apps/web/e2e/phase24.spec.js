// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { BASE } from './flows.js';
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

const FLAGS = ['onboarding.v2', 'discovery.college_filter.v1'];

/** Flags are cached for 30 s, so a change needs that long to reach everyone. @param {boolean} on */
async function setFlags(on) {
  await withDb(async (sql) => {
    for (const key of FLAGS) {
      await sql`INSERT INTO platform.feature_flags (key, enabled, rules)
        VALUES (${key}, ${on}, '[]')
        ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 32_000));
}

test.afterAll(async () => {
  await setFlags(false);
});

test('Phase 24: new sign-up asks the first name and shows the verified college; a pending profile gets the hub and "Who can see my profile"', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  await setFlags(true);
  const context = await browser.newContext({ baseURL: BASE() });
  const page = await context.newPage();
  const email = `e2e-p24-${Date.now()}@northfield.example.edu`;
  await page.goto('/');
  await page.getByRole('textbox', { name: 'College email' }).fill(email);
  const before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();

  // D8: the college is read-only, from the verified email; the first name is asked here.
  await expect(page.getByText(/Verified as a .+ student/)).toBeVisible();
  await page.getByRole('textbox', { name: 'First name' }).fill('Meera');
  await page.getByLabel('Date of birth').fill('2004-04-12');
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByRole('button', { name: 'Create my account' }).click();

  // D6: a pending profile may use the app; Discover shows the completion hub, not the deck.
  await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/\d+% complete/).first()).toBeVisible();
  await expect(page.getByText(/of 9 done/).first()).toBeVisible();
  // The name from sign-up already counts.
  await expect(page.getByText('Your first name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue setup' })).toBeVisible();

  // ADR 0115: the split setting in Settings.
  await page.getByRole('link', { name: 'Settings' }).first().click();
  const group = page.getByRole('group', { name: 'Who can see my profile' });
  await expect(group).toBeVisible();
  await group.getByRole('radio', { name: 'Only students from my college' }).click();
  await expect(group.getByRole('radio', { name: 'Only students from my college' })).toBeChecked();
  await page.reload();
  await expect(
    page
      .getByRole('group', { name: 'Who can see my profile' })
      .getByRole('radio', { name: 'Only students from my college' }),
  ).toBeChecked();
  await context.close();
});
