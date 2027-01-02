// @ts-check
import { expect } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { codeAfter, codeCount } from './stack.js';

export const SHOTS = new URL('../../../docs/phases/assets/', import.meta.url);
export const BASE = () => /** @type {string} */ (process.env.E2E_BASE_URL);
/** The API for direct (non-browser) calls: its own origin, so it works in both stack modes. */
export const API = () => /** @type {string} */ (process.env.E2E_API_URL);
/** Seeded synthetic users are 18–25; these two are older and look for 30–40, so their decks hold each other. */
const BIRTH_DATE = '1990-04-12';

/**
 * A photo-like JPEG (gradients and shapes, 1600×2000) drawn in the page, so the browser's own
 * resize path (to 2048 px) runs on it.
 * @param {import('@playwright/test').Page} page @param {number} hue
 */
export async function makeJpeg(page, hue) {
  const base64 = await page.evaluate(async (h) => {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 2000;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const gradient = ctx.createLinearGradient(0, 0, 1600, 2000);
    gradient.addColorStop(0, `hsl(${h}, 70%, 60%)`);
    gradient.addColorStop(1, `hsl(${(h + 120) % 360}, 60%, 30%)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1600, 2000);
    for (let i = 0; i < 40; i += 1) {
      ctx.fillStyle = `hsla(${(h + i * 9) % 360}, 80%, 50%, 0.4)`;
      ctx.beginPath();
      ctx.arc((i * 211) % 1600, (i * 347) % 2000, 60 + (i % 7) * 25, 0, Math.PI * 2);
      ctx.fill();
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    const bytes = new Uint8Array(await /** @type {Blob} */ (blob).arrayBuffer());
    let text = '';
    for (const b of bytes) text += String.fromCharCode(b);
    return btoa(text);
  }, hue);
  return Buffer.from(base64, 'base64');
}

/**
 * No serious axe violations, retried for a few seconds so a colour that is still fading in (a
 * button that just became enabled) does not count.
 * @param {import('@playwright/test').Page} page
 */
async function settledAxe(page) {
  await expect(async () => expect(await seriousViolations(page)).toEqual([])).toPass({
    timeout: 5000,
  });
}

/**
 * Signs up a new student and completes onboarding through the UI.
 * @param {import('@playwright/test').Browser} browser
 * @param {{ name: string, gender: 'Woman' | 'Man', seeking: 'Woman' | 'Man', colorScheme?: 'light' | 'dark', shots?: boolean, discoverability?: 'Nobody' | 'My college' | 'All colleges' }} who
 * `discoverability` is the required Search choice (Phase 21); nobody can find the person by default.
 * @returns {Promise<{ context: import('@playwright/test').BrowserContext, page: import('@playwright/test').Page, email: string }>}
 */
export async function onboard(
  browser,
  { name, gender, seeking, colorScheme = 'light', shots = false, discoverability = 'Nobody' },
) {
  const context = await browser.newContext({ baseURL: BASE(), colorScheme, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    throw error;
  });
  const email = `e2e-${name.toLowerCase()}-${Date.now()}@northfield.example.edu`;
  await page.goto('/');
  await page.getByRole('textbox', { name: 'College email' }).fill(email);
  const before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Date of birth').fill(BIRTH_DATE);
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByRole('button', { name: 'Create my account' }).click();

  // 1. About you
  await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByRole('textbox', { name: 'First name' }).fill(name);
  await page.getByRole('radio', { name: gender, exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // 2. Who to meet
  await expect(page.getByRole('heading', { name: 'Who would you like to meet?' })).toBeVisible();
  await page.getByRole('checkbox', { name: seeking, exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // 3. Ages
  await expect(page.getByRole('heading', { name: 'Which ages?' })).toBeVisible();
  await page.getByRole('spinbutton', { name: 'From' }).fill('30');
  await page.getByRole('spinbutton', { name: 'To' }).fill('40');
  await page.getByRole('button', { name: 'Continue' }).click();
  // 4. Looking for (Phase 16)
  await expect(page.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
  await page.getByRole('radio', { name: 'A long-term relationship' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // 5. Photos: two real JPEGs through the browser (resize → presign → PUT with CORS → confirm).
  await expect(page.getByRole('heading', { name: 'Add your photos' })).toBeVisible();
  const continueButton = page.getByRole('button', { name: 'Continue' });
  await expect(continueButton).toBeDisabled();
  await page.getByTestId('photo-input').setInputFiles([
    { name: 'one.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 20) },
    { name: 'two.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 200) },
  ]);
  await expect(page.getByText('Approved', { exact: true })).toHaveCount(2, { timeout: 30_000 });
  expect(await seriousViolations(page)).toEqual([]);
  if (shots) await page.screenshot({ path: new URL('phase12-web-photos.png', SHOTS).pathname });
  // Reorder: the second photo becomes the main one (and stays so after a reload).
  const photos = page.getByRole('img', { name: /^Your photo/ });
  const secondSrc = await photos.nth(1).getAttribute('src');
  // The new order shows at once (optimistic); wait until the server has saved it before the
  // reload, or a slow run can reload first and show the old order.
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/photos/order') && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Move photo 2 earlier' }).click();
  await expect(photos.nth(0)).toHaveAttribute('src', /** @type {string} */ (secondSrc));
  expect((await saved).ok()).toBe(true);
  // Onboarding resumes where it was after a reload.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Add your photos' })).toBeVisible();
  await expect(photos.nth(0)).toHaveAttribute('src', /** @type {string} */ (secondSrc));
  await continueButton.click();
  // 6. Bio, 7. interests, 8. one prompt (Phase 16)
  await expect(page.getByRole('heading', { name: 'Tell us about you' })).toBeVisible();
  await settledAxe(page);
  await page
    .getByRole('textbox', { name: 'About me' })
    .fill(`Hi, I am ${name}. I like long walks, good chai and bad puns.`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'What do you enjoy?' })).toBeVisible();
  await settledAxe(page);
  for (const interest of ['Cricket', 'Coffee', 'Movies']) {
    await page.getByRole('button', { name: interest, exact: true }).click();
  }
  if (shots) await page.screenshot({ path: new URL('phase16-web-interests.png', SHOTS).pathname });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Show your personality' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a prompt' }).click();
  await page.getByRole('textbox', { name: 'Your answer' }).fill('A long walk and a strong chai.');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  if (shots) await page.screenshot({ path: new URL('phase16-web-prompt.png', SHOTS).pathname });
  // The button's colour fades when it becomes enabled; check once it has settled.
  await settledAxe(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  // 9 to 11 are optional: skip them.
  for (const title of ['A bit more about you', 'Relationship style', 'Dealbreakers']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await settledAxe(page);
    await page.getByRole('button', { name: 'Skip' }).click();
  }
  // 12. Summary: the server checks every requirement and completes onboarding.
  await expect(page.getByRole('heading', { name: 'You are in' })).toBeVisible();
  // Phase 21: with search.v1 on, who can find me is required (nothing is preselected).
  // eslint-disable-next-line security/detect-non-literal-regexp -- a fixed test option, not user input
  const choice = page.getByRole('radio', { name: new RegExp(`^${discoverability}`) });
  // The choice loads after the screen; when the flag is off it never appears.
  await choice.waitFor({ timeout: 8_000 }).catch(() => {});
  if ((await choice.count()) > 0) {
    // Saved on the server at once, so the radio turns on after the reply (not on the click).
    await choice.click();
    await expect(choice).toBeChecked();
  }
  await page.getByRole('button', { name: 'Finish and start discovering' }).click();
  await expect(page.getByRole('heading', { name: 'You are all set' })).toBeVisible();
  await page.getByRole('button', { name: 'Start discovering' }).click();
  await expect(page).toHaveURL(/\/$/);
  return { context, page, email };
}

/**
 * Waits until `name`'s card is on top of the deck. Other test users (same age band) are passed
 * over, and a fresh deck is requested while it is empty (decks are rebuilt in the background
 * when a profile becomes active).
 * @param {import('@playwright/test').Page} page @param {string} name
 */
export async function waitForCard(page, name) {
  // The card's accessible name is "Name, age".
  const card = page.getByRole('article', { name: `${name}, ` });
  await expect(async () => {
    if (await card.isVisible()) return;
    const other = page.getByRole('article');
    if (await other.isVisible()) {
      await page.getByRole('button', { name: 'Pass', exact: true }).click();
    } else {
      const again = page.getByRole('button', { name: 'Check again' });
      if (await again.isVisible()) await again.click();
    }
    await expect(card).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  return card;
}

/**
 * Two new students who match: both onboard, each likes the other, and both close the match
 * moment. Returns their contexts and pages, on the home shell.
 * @param {import('@playwright/test').Browser} browser
 * @param {{ woman: string, man: string, colorScheme?: 'light' | 'dark' }} names
 */
export async function matchedPair(browser, { woman, man, colorScheme = 'light' }) {
  const a = await onboard(browser, { name: woman, gender: 'Woman', seeking: 'Man', colorScheme });
  const b = await onboard(browser, { name: man, gender: 'Man', seeking: 'Woman', colorScheme });
  await (
    await waitForCard(a.page, man)
  )
    .page()
    .getByRole('button', { name: 'Like', exact: true })
    .click();
  await (
    await waitForCard(b.page, woman)
  )
    .page()
    .getByRole('button', { name: 'Like', exact: true })
    .click();
  for (const who of [a, b]) {
    const dialog = who.page.getByRole('dialog', { name: 'It’s a match!' });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole('button', { name: 'Keep discovering' }).click();
  }
  return { a, b };
}

/**
 * Opens the chat with `name` from the Chats tab.
 * @param {import('@playwright/test').Page} page @param {string} name
 */
export async function openChat(page, name) {
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  // The row's accessible name starts with the person's name (then the preview).
  await page.getByRole('list').getByRole('button', { name }).first().click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  return page.getByRole('log', { name: `Messages with ${name}` });
}

/**
 * Upload fix (ADR 0146): serves every page with the production `_headers` that
 * `scripts/pages-headers.js` writes for Cloudflare Pages (the same Content-Security-Policy and
 * Permissions-Policy), built without any storage upload host: images now go to the API, so
 * `connect-src` has only the API (and its socket), the live check's AWS hosts and 'self'. The
 * placeholder API origin becomes this stack's API; `upgrade-insecure-requests` is dropped
 * because the local stack is plain HTTP. Returns the CSP violations the pages reported.
 * @param {import('@playwright/test').BrowserContext} context
 * @returns {Promise<{ csp: string, violations: () => Promise<string[]> }>}
 */
export async function useProductionHeaders(context) {
  const { pagesHeaders } = await import('../../../scripts/pages-headers.js');
  const placeholder = 'https://api.vouch.invalid';
  const file = pagesHeaders({ app: 'web', api: placeholder, cdn: 'https://cdn.vouch.invalid' });
  /** The value of one header line of the `_headers` file. @param {string} name */
  const header = (name) => {
    const line = file.split('\n').find((l) => l.startsWith(`  ${name}: `));
    return /** @type {string} */ (line?.slice(name.length + 4));
  };
  const crossOrigin = process.env.E2E_CROSS_ORIGIN === '1';
  const api = new URL(crossOrigin ? /** @type {string} */ (process.env.E2E_API_URL) : BASE())
    .origin;
  const csp = header('Content-Security-Policy')
    .replaceAll(placeholder, api)
    .replaceAll('wss://api.vouch.invalid', api.replace(/^http/, 'ws'))
    .replace(/;\s*upgrade-insecure-requests/, '');
  const permissions = header('Permissions-Policy');
  await context.addInitScript(() => {
    const g = /** @type {any} */ (globalThis);
    g.__cspViolations = [];
    g.document.addEventListener('securitypolicyviolation', (/** @type {any} */ event) => {
      g.__cspViolations.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await context.route(`${BASE()}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy': csp,
        'permissions-policy': permissions,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'cross-origin-opener-policy': 'same-origin',
      },
    });
  });
  /** @type {string[]} */
  const seen = [];
  context.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) seen.push(message.text());
  });
  return {
    csp,
    violations: async () => {
      const fromPages = await Promise.all(
        context
          .pages()
          .map((p) => p.evaluate(() => /** @type {any} */ (globalThis).__cspViolations ?? [])),
      );
      return [...seen, ...fromPages.flat()];
    },
  };
}
