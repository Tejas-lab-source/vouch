// @ts-check
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { BASE, makeJpeg, SHOTS } from './flows.js';
import { codeAfter, codeCount } from './stack.js';

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

/** @param {import('@playwright/test').Page} page @param {string} name */
const shot = (page, name) =>
  page.screenshot({ path: new URL(`phase15a-${name}.png`, SHOTS).pathname, fullPage: true });

/**
 * Phase 15A (ADR 0032): a student without a college email signs up with a personal email and
 * goes through every Path 2 step in the browser (development face provider), up to review.
 */
test('Path 2: personal email, phone code, reference photo, live face check, ID, waiting for review', async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: BASE(), deviceScaleFactor: 2 });
  const page = await context.newPage();
  const email = `e2e-p2-${Date.now()}@personal.example.com`;

  await page.goto('/sign-in');
  await page
    .getByRole('button', { name: 'No college email? Sign up with your student ID' })
    .click();
  await expect(page.getByRole('heading', { name: 'Sign up with your student ID' })).toBeVisible();
  await shot(page, 'web-path2-sign-up');
  await page.getByRole('textbox', { name: 'Personal email' }).fill(email);
  let before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Date of birth').fill('2004-05-17');
  await page.getByLabel('Your college').selectOption({ index: 1 });
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByLabel(/I agree to a short live face check/).check();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Create my account' }).click();

  // Phone
  await expect(page).toHaveURL(/\/verify$/);
  await expect(page.getByRole('heading', { name: 'Your phone number' })).toBeVisible();
  await shot(page, 'web-path2-phone');
  await page.getByRole('textbox', { name: 'Mobile number (India)' }).fill('98765 43210');
  before = await codeCount();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: /Code from the SMS/ })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();

  // Reference photo
  await expect(page.getByRole('heading', { name: 'A clear photo of your face' })).toBeVisible();
  await page.getByLabel('Reference photo').setInputFiles({
    name: 'me.jpg',
    mimeType: 'image/jpeg',
    buffer: await makeJpeg(page, 20),
  });
  await page.getByRole('button', { name: 'Continue' }).click();

  // The short live face check (development provider: the outcome is chosen)
  await expect(page.getByRole('heading', { name: 'A short live face check' })).toBeVisible();
  await shot(page, 'web-path2-face-check');
  await page.getByRole('button', { name: 'Start the face check' }).click();
  await page.getByRole('button', { name: 'Simulate a passed check' }).click();

  // Student ID, front and back
  await expect(page.getByRole('heading', { name: 'Your student ID' })).toBeVisible();
  await page.getByLabel('Front of the ID').setInputFiles({
    name: 'front.jpg',
    mimeType: 'image/jpeg',
    buffer: await makeJpeg(page, 200),
  });
  await page.getByLabel('Back of the ID').setInputFiles({
    name: 'back.jpg',
    mimeType: 'image/jpeg',
    buffer: await makeJpeg(page, 280),
  });
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText(/A moderator is checking your ID/)).toBeVisible({ timeout: 20_000 });
  expect(await seriousViolations(page)).toEqual([]);
  await shot(page, 'web-path2-waiting');
  await context.close();
});

test('victim help (English and Hindi) and the public grievance form need no account', async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: BASE(), deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto('/safety/help');
  await expect(
    page.getByRole('heading', { name: 'Being threatened or blackmailed?' }),
  ).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await shot(page, 'web-victim-help');
  await page.getByRole('button', { name: 'हिन्दी में पढ़ें' }).click();
  await expect(page.getByText(/पैसे न दें/)).toBeVisible();
  await shot(page, 'web-victim-help-hi');

  await page.goto('/grievance');
  await expect(
    page.getByRole('heading', { name: 'Complaints and takedown requests' }),
  ).toBeVisible();
  // Checked before typing: the Send button's colour animates as it becomes enabled.
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByLabel('Someone is pretending to be me').check();
  await page.getByRole('textbox', { name: /Your email/ }).fill('complainant@example.com');
  await page
    .getByRole('textbox', { name: 'What happened' })
    .fill('A profile is using my photos and my name.');
  await shot(page, 'web-grievance');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/Your reference is G-[A-Z0-9]{8}/)).toBeVisible();
  await context.close();
});
