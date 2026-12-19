// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename, no-console -- local screenshot run */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { BASE, matchedPair, onboard, openChat, waitForCard } from '../e2e/flows.js';
import { codeAfter, codeCount } from '../e2e/stack.js';

/**
 * Phase 28 checkpoint: Discover, Chat, Settings and sign-in, light and dark, on web (desktop and
 * phone) and the mobile app (Expo web export). Written to CHECKPOINT_OUT. Not part of CI.
 */
const OUT =
  process.env.CHECKPOINT_OUT ??
  new URL('../test-results-design/checkpoint/', import.meta.url).pathname;
const MOBILE = () => /** @type {string} */ (process.env.E2E_MOBILE_URL);
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
/** @type {('light' | 'dark')[]} */
const SCHEMES = ['light', 'dark'];

test.describe.configure({ mode: 'serial', timeout: 1_200_000 });

/** @param {import('@playwright/test').Page} page @param {string} name */
async function snap(page, name) {
  await mkdir(OUT, { recursive: true });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

/** Snaps the page on desktop and phone widths in both themes. @param {import('@playwright/test').Page} page @param {string} name */
async function web(page, name) {
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(DESKTOP);
    await snap(page, `web-desktop-${name}-${scheme}`);
    await page.setViewportSize(PHONE);
    await snap(page, `web-phone-${name}-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(DESKTOP);
}

test('Phase 28 checkpoint screens', async ({ browser }) => {
  // Sign-in, signed out.
  const out = await browser.newContext({
    baseURL: BASE(),
    viewport: DESKTOP,
    deviceScaleFactor: 2,
  });
  const guest = await out.newPage();
  await guest.goto('/sign-in');
  await web(guest, 'sign-in');
  await out.close();

  // A matched pair who chat, and a third student whose deck shows Ananya.
  const { a: ananya, b: arjun } = await matchedPair(browser, { woman: 'Ananya', man: 'Arjun' });
  await openChat(ananya.page, 'Arjun');
  await openChat(arjun.page, 'Ananya');
  for (const [who, text] of [
    [ananya, 'Hey Arjun! How is college?'],
    [arjun, 'Hey! Great. You?'],
    [ananya, 'Same here! Coffee after the 4 pm lecture?'],
  ]) {
    const page = /** @type {any} */ (who).page;
    await page.getByRole('textbox', { name: 'Message' }).fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText(/** @type {string} */ (text))).toBeVisible();
  }
  await web(ananya.page, 'chat');
  await ananya.page.goto('/settings');
  await web(ananya.page, 'settings');

  const rohan = await onboard(browser, { name: 'Rohan', gender: 'Man', seeking: 'Woman' });
  await waitForCard(rohan.page, 'Ananya');
  await web(rohan.page, 'discover');

  // The mobile app (signing in there ends Ananya's web session, so it goes last).
  if (MOBILE()) {
    for (const scheme of SCHEMES) {
      const ctx = await browser.newContext({
        baseURL: MOBILE(),
        viewport: PHONE,
        deviceScaleFactor: 2,
        hasTouch: true,
        colorScheme: scheme,
      });
      const me = await ctx.newPage();
      await me.goto('/');
      const start = me
        .getByRole('button', { name: /Get started|I already have an account/ })
        .first();
      const field = me.getByLabel('College email', { exact: true });
      await expect(start.or(field).first()).toBeVisible({ timeout: 30_000 });
      if (await start.isVisible()) await start.click();
      await snap(me, `mobile-sign-in-${scheme}`);
      await field.fill(rohan.email);
      const before = await codeCount();
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect.poll(() => codeAfter(before), { timeout: 15_000 }).not.toBeNull();
      await me.getByLabel('Six-digit code', { exact: true }).fill(String(await codeAfter(before)));
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(me.getByText('Ananya').first()).toBeVisible({ timeout: 60_000 });
      await snap(me, `mobile-discover-${scheme}`);
      await me.goto('/settings');
      await snap(me, `mobile-settings-${scheme}`);
      await ctx.close();
    }
    // Chat on mobile, as Ananya.
    for (const scheme of SCHEMES) {
      const ctx = await browser.newContext({
        baseURL: MOBILE(),
        viewport: PHONE,
        deviceScaleFactor: 2,
        hasTouch: true,
        colorScheme: scheme,
      });
      const me = await ctx.newPage();
      await me.goto('/');
      const start = me
        .getByRole('button', { name: /Get started|I already have an account/ })
        .first();
      const field = me.getByLabel('College email', { exact: true });
      await expect(start.or(field).first()).toBeVisible({ timeout: 30_000 });
      if (await start.isVisible()) await start.click();
      await field.fill(ananya.email);
      const before = await codeCount();
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect.poll(() => codeAfter(before), { timeout: 15_000 }).not.toBeNull();
      await me.getByLabel('Six-digit code', { exact: true }).fill(String(await codeAfter(before)));
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      await me.waitForTimeout(3000);
      await me.goto('/chats');
      await me.waitForTimeout(2000);
      await me
        .getByRole('button', { name: /^Arjun/ })
        .first()
        .click();
      await me.waitForTimeout(2000);
      await snap(me, `mobile-chat-${scheme}`);
      await ctx.close();
    }
  }
  for (const who of [ananya, arjun, rohan]) await who.context.close().catch(() => {});
});
