// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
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

/** The flag is cached for 30 s, so a change needs that long to reach everyone. @param {boolean} on */
async function setFlag(on) {
  await withDb(
    (sql) => sql`INSERT INTO platform.feature_flags (key, enabled, rules)
      VALUES ('profile.privacy.v1', ${on}, '[]')
      ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
  );
  await new Promise((resolve) => setTimeout(resolve, 32_000));
}

test.afterAll(async () => {
  await setFlag(false);
});

test('a new student must choose public or private before finishing; private explains why it is unavailable; settings and "see as others see you" work', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  await setFlag(true);
  const context = await browser.newContext({ baseURL: BASE() });
  const page = await context.newPage();
  const email = `e2e-privacy-${Date.now()}@northfield.example.edu`;
  await page.goto('/');
  await page.getByRole('textbox', { name: 'College email' }).fill(email);
  const before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Date of birth').fill('1990-04-12');
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByRole('button', { name: 'Create my account' }).click();

  await page.getByRole('textbox', { name: 'First name' }).fill('Priya');
  await page.getByRole('radio', { name: 'Woman', exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('checkbox', { name: 'Man', exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('spinbutton', { name: 'From' }).fill('30');
  await page.getByRole('spinbutton', { name: 'To' }).fill('40');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('radio', { name: 'A long-term relationship' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByTestId('photo-input').setInputFiles([
    { name: 'one.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 20) },
    { name: 'two.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 200) },
  ]);
  await expect(page.getByText('Approved', { exact: true })).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page
    .getByRole('textbox', { name: 'About me' })
    .fill('Hi, I am Priya. I like long walks, good chai and bad puns.');
  await page.getByRole('button', { name: 'Continue' }).click();
  for (const interest of ['Cricket', 'Coffee', 'Movies']) {
    await page.getByRole('button', { name: interest, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Add a prompt' }).click();
  await page.getByRole('textbox', { name: 'Your answer' }).fill('A long walk and a strong chai.');
  await page.getByRole('button', { name: 'Continue' }).click();
  for (const _ of ['lifestyle', 'style', 'dealbreakers']) {
    await page.getByRole('button', { name: 'Skip' }).click();
  }

  // The summary: nothing is preselected, finishing is blocked until a choice is made.
  await expect(page.getByRole('heading', { name: 'Who sees your whole profile?' })).toBeVisible();
  for (const radio of await page.getByRole('radio').all()) await expect(radio).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Finish and start discovering' })).toBeDisabled();
  // A college-email student has no verified face yet: Private says how to fix that.
  await expect(page.getByRole('radio', { name: /Private/ })).toBeDisabled();
  await expect(page.getByText(/Verify your face first/)).toBeVisible();
  await page.getByRole('radio', { name: /Public/ }).click();
  await expect(page.getByRole('radio', { name: /Public/ })).toBeChecked();
  // Phase 21: who can find me in Search is also required, with nothing preselected.
  await expect(page.getByRole('button', { name: 'Finish and start discovering' })).toBeDisabled();
  // Saved on the server at once, so the radio turns on after the reply.
  const nobody = page.locator('input[name="onboarding-search"][value="nobody"]');
  await nobody.click();
  await expect(nobody).toBeChecked();
  await expect(page.getByRole('button', { name: 'Finish and start discovering' })).toBeEnabled();
  await page.getByRole('button', { name: 'Finish and start discovering' }).click();
  await expect(page.getByRole('heading', { name: 'You are all set' })).toBeVisible();
  await page.getByRole('button', { name: 'Start discovering' }).click();

  // Settings → Privacy shows the choice, and "See as others see you" renders the card.
  await page.goto('/settings');
  await expect(page.getByRole('radio', { name: /Public/ })).toBeChecked();
  await page.getByRole('button', { name: 'See as others see you' }).click();
  await expect(page.getByRole('heading', { name: 'How others see you' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'How others see you' }).getByRole('note'),
  ).toHaveCount(0);
  await context.close();
});
