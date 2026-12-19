// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename, no-console -- local screenshot tour */
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { buildLanding } from '../../../scripts/landing-build.js';
import { BASE, makeJpeg, matchedPair, onboard, openChat, waitForCard } from '../e2e/flows.js';
import { codeAfter, codeCount } from '../e2e/stack.js';
import { totp } from './totp.js';

/**
 * UI tour: a screenshot of every page (web desktop + phone, admin panels, landing, mobile app),
 * synthetic data, in the theme TOUR_SCHEME names (light by default, or dark; Phase 28). The admin
 * console is always light. Written to TOUR_OUT (default: test-results-design/tour).
 * Each shot is best-effort: a failure is logged and the tour goes on.
 */
const OUT =
  process.env.TOUR_OUT ?? new URL('../test-results-design/tour/', import.meta.url).pathname;
const MOBILE = () => /** @type {string} */ (process.env.E2E_MOBILE_URL);
const ADMIN = () => JSON.parse(/** @type {string} */ (process.env.E2E_ADMIN));
/** @type {'light' | 'dark'} */
const SCHEME = process.env.TOUR_SCHEME === 'dark' ? 'dark' : 'light';
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
/** @type {{ file: string, group: string, title: string, ok: boolean, error?: string }[]} */
const INDEX = [];
let n = 0;

test.describe.configure({ mode: 'serial', timeout: 2_400_000 });

/** @param {string} title */
const slug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * @param {import('@playwright/test').Page} page @param {string} group @param {string} title
 * @param {{ fullPage?: boolean, wait?: number }} [o]
 */
async function snap(page, group, title, { fullPage = true, wait = 1200 } = {}) {
  n += 1;
  const file = `${group}/${String(n).padStart(3, '0')}-${slug(title)}.jpg`;
  try {
    await mkdir(join(OUT, group), { recursive: true });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(wait);
    await page.screenshot({ path: join(OUT, file), type: 'jpeg', quality: 80, fullPage });
    INDEX.push({ file, group, title, ok: true });
  } catch (error) {
    console.log(`[tour] ${title} failed: ${error}`);
    INDEX.push({ file, group, title, ok: false, error: String(error).slice(0, 200) });
  }
}

/** Visits a path and snaps it on desktop, then on a phone-sized viewport. */
async function both(
  /** @type {import('@playwright/test').Page} */ page,
  /** @type {string} */ path,
  /** @type {string} */ title,
) {
  try {
    await page.setViewportSize(DESKTOP);
    await page.goto(path);
  } catch (error) {
    console.log(`[tour] goto ${path}: ${error}`);
  }
  await snap(page, 'web-desktop', title);
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await snap(page, 'web-phone', title);
  await page.setViewportSize(DESKTOP);
}

/** @param {() => Promise<unknown>} fn @param {string} label */
async function attempt(fn, label) {
  try {
    await fn();
  } catch (error) {
    console.log(`[tour] step "${label}" failed: ${String(error).slice(0, 300)}`);
  }
}

test.afterAll(async () => {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, 'index.json'), JSON.stringify(INDEX, null, 2));
});

test('UI tour: every page', async ({ browser }) => {
  // --- Landing ---------------------------------------------------------------------------
  await attempt(async () => {
    const ctx = await browser.newContext({
      viewport: DESKTOP,
      deviceScaleFactor: 1,
      colorScheme: SCHEME,
    });
    const landing = await ctx.newPage();
    const site = await mkdtemp(join(tmpdir(), 'landing-'));
    await buildLanding(site, {
      SITE_URL: 'https://example.app',
      WEB_URL: 'https://app.example.app',
      GRIEVANCE_EMAIL: 'grievance@example.app',
    });
    const types = new Map([
      ['.html', 'text/html'],
      ['.svg', 'image/svg+xml'],
      ['.woff2', 'font/woff2'],
      ['.css', 'text/css'],
      ['.png', 'image/png'],
    ]);
    await landing.route('http://landing.test/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const file = join(site, path === '/' ? 'index.html' : path);
      const body = await readFile(file).catch(() => null);
      if (!body) return route.fulfill({ status: 404 });
      return route.fulfill({ body, contentType: types.get(extname(file)) ?? 'text/plain' });
    });
    await landing.goto('http://landing.test/');
    await snap(landing, 'landing', 'Landing page (desktop)');
    await landing.setViewportSize(PHONE);
    await snap(landing, 'landing', 'Landing page (phone)');
    await ctx.close();
  }, 'landing');

  // --- Web, signed out -------------------------------------------------------------------
  const outCtx = await browser.newContext({
    baseURL: BASE(),
    viewport: DESKTOP,
    deviceScaleFactor: 1,
    colorScheme: SCHEME,
  });
  const out = await outCtx.newPage();
  for (const [path, title] of [
    ['/sign-in', 'Sign in'],
    ['/privacy', 'Privacy notice'],
    ['/security/not-me', 'Security - this was not me'],
    ['/verify/face', 'Face check link'],
    ['/appeal', 'Ban appeal'],
    ['/safety/help', 'Safety help'],
    ['/grievance', 'Grievance form'],
    ['/club-guidelines', 'Club guidelines'],
    ['/ui-kit', 'UI kit'],
    ['/this-page-does-not-exist', 'Not found (404)'],
  ]) {
    await both(out, path, title);
  }
  // The code step of sign-in.
  await attempt(async () => {
    await out.goto('/sign-in');
    await out
      .getByRole('textbox', { name: 'College email' })
      .fill(`tour-${Date.now()}@northfield.example.edu`);
    const before = await codeCount();
    await out.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
    await snap(out, 'web-desktop', 'Sign in - enter code');
    await out
      .getByRole('textbox', { name: 'Six-digit code' })
      .fill(String(await codeAfter(before)));
    await out.getByRole('button', { name: 'Continue' }).click();
    await out.getByLabel('Date of birth').waitFor({ timeout: 10_000 });
    await snap(out, 'web-desktop', 'Sign up - details and consent');
  }, 'sign-in code');
  await outCtx.close();

  // --- Web onboarding, every step (a fresh student) --------------------------------------
  await attempt(async () => {
    const ctx = await browser.newContext({
      baseURL: BASE(),
      viewport: DESKTOP,
      deviceScaleFactor: 1,
      colorScheme: SCHEME,
    });
    const p = await ctx.newPage();
    const email = `tour-kavya-${Date.now()}@northfield.example.edu`;
    await p.goto('/');
    await p.getByRole('textbox', { name: 'College email' }).fill(email);
    const before = await codeCount();
    await p.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
    await p.getByRole('textbox', { name: 'Six-digit code' }).fill(String(await codeAfter(before)));
    await p.getByRole('button', { name: 'Continue' }).click();
    await p.getByLabel('Date of birth').fill('1991-02-03');
    await p.getByLabel(/I agree to the privacy notice/).check();
    await p.getByRole('button', { name: 'Create my account' }).click();
    const step = async (/** @type {string} */ heading) => {
      await expect(p.getByRole('heading', { name: heading })).toBeVisible({ timeout: 20_000 });
      await snap(p, 'web-onboarding', `Onboarding - ${heading}`);
    };
    await step('About you');
    await p.getByRole('textbox', { name: 'First name' }).fill('Kavya');
    await p.getByRole('radio', { name: 'Woman', exact: true }).check();
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('Who would you like to meet?');
    await p.getByRole('checkbox', { name: 'Man', exact: true }).check();
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('Which ages?');
    await p.getByRole('spinbutton', { name: 'From' }).fill('30');
    await p.getByRole('spinbutton', { name: 'To' }).fill('40');
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('What are you looking for?');
    await p.getByRole('radio', { name: 'A long-term relationship' }).check();
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('Add your photos');
    await p.getByTestId('photo-input').setInputFiles([
      { name: 'one.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(p, 40) },
      { name: 'two.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(p, 260) },
    ]);
    await expect(p.getByText('Approved', { exact: true })).toHaveCount(2, { timeout: 30_000 });
    await snap(p, 'web-onboarding', 'Onboarding - photos added');
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('Tell us about you');
    await p
      .getByRole('textbox', { name: 'About me' })
      .fill('Bookworm, chai person, weekend hiker.');
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('What do you enjoy?');
    for (const i of ['Cricket', 'Coffee', 'Movies'])
      await p.getByRole('button', { name: i, exact: true }).click();
    await snap(p, 'web-onboarding', 'Onboarding - interests chosen');
    await p.getByRole('button', { name: 'Continue' }).click();
    await step('Show your personality');
    await p.getByRole('button', { name: 'Add a prompt' }).click();
    await p.getByRole('textbox', { name: 'Your answer' }).fill('Sunrise trek, then dosa.');
    await snap(p, 'web-onboarding', 'Onboarding - prompt answered');
    await p.getByRole('button', { name: 'Continue' }).click();
    for (const title of ['A bit more about you', 'Relationship style', 'Dealbreakers']) {
      await step(title);
      await p.getByRole('button', { name: 'Skip' }).click();
    }
    await step('You are in');
    const nobody = p.getByRole('radio', { name: /^Nobody/ });
    await nobody.waitFor({ timeout: 8000 }).catch(() => {});
    if ((await nobody.count()) > 0) await nobody.click();
    await p.getByRole('button', { name: 'Finish and start discovering' }).click();
    await step('You are all set');
    await ctx.close();
  }, 'onboarding');

  // --- Web, signed in: a matched pair who chat, and a third student ----------------------
  const { a: ananya, b: arjun } = await matchedPair(browser, {
    woman: 'Ananya',
    man: 'Arjun',
    colorScheme: SCHEME,
  });
  await openChat(ananya.page, 'Arjun');
  await openChat(arjun.page, 'Ananya');
  for (const [who, text] of [
    [ananya, 'Hey Arjun! How is college?'],
    [arjun, 'Hey! Great. You?'],
    [ananya, 'Same here! Coffee later?'],
    [arjun, 'Sure, after the 4 pm lecture?'],
  ]) {
    const page = /** @type {any} */ (who).page;
    await page.getByRole('textbox', { name: 'Message' }).fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText(/** @type {string} */ (text))).toBeVisible();
  }
  const a = ananya.page;
  await a.setViewportSize(DESKTOP);
  await snap(a, 'web-desktop', 'Chat conversation');
  await a.setViewportSize(PHONE);
  await snap(a, 'web-phone', 'Chat conversation');
  await a.setViewportSize(DESKTOP);
  await attempt(async () => {
    await a.getByRole('button', { name: 'More options' }).click();
    await a.getByRole('button', { name: 'Report', exact: true }).click();
    const report = a.getByRole('dialog', { name: 'Report Arjun' });
    await report.waitFor();
    await snap(a, 'web-desktop', 'Report dialog', { fullPage: false });
    await report.getByRole('radio', { name: 'Spam or scam' }).check();
    await report
      .getByRole('textbox', { name: /Anything else/ })
      .fill('Synthetic report for the UI tour.');
    await report.getByRole('button', { name: 'Send report' }).click();
    await expect(report.getByRole('status')).toBeVisible();
    await a.keyboard.press('Escape');
  }, 'report dialog');

  // Rohan likes Ananya, so Ananya gets a card and a match moment.
  const rohan = await onboard(browser, {
    name: 'Rohan',
    gender: 'Man',
    seeking: 'Woman',
    colorScheme: SCHEME,
  });
  await attempt(async () => {
    await rohan.page.setViewportSize(DESKTOP);
    await waitForCard(rohan.page, 'Ananya');
    await snap(rohan.page, 'web-desktop', 'Discover - swipe deck', { fullPage: false });
    await rohan.page.setViewportSize(PHONE);
    await snap(rohan.page, 'web-phone', 'Discover - swipe deck', { fullPage: false });
    await rohan.page.setViewportSize(DESKTOP);
    await rohan.page.getByRole('button', { name: 'Like', exact: true }).click();
  }, 'rohan deck');
  await attempt(async () => {
    await a.goto('/');
    await waitForCard(a, 'Rohan');
    const view = a.getByRole('button', { name: /View profile|More about/ }).first();
    if (await view.isVisible().catch(() => false)) {
      await view.click();
      await snap(a, 'web-desktop', 'Full profile (from deck)');
      await a.keyboard.press('Escape');
    }
    await a.getByRole('button', { name: 'Like', exact: true }).click();
    const dialog = a.getByRole('dialog', { name: 'It’s a match!' });
    await dialog.waitFor({ timeout: 15_000 });
    await snap(a, 'web-desktop', 'Its a match', { fullPage: false });
    await dialog.getByRole('button', { name: 'Keep discovering' }).click();
    await a.waitForTimeout(800);
    await snap(a, 'web-desktop', 'Discover - deck empty or next');
  }, 'match moment');

  for (const [path, title] of [
    ['/matches', 'Matches'],
    ['/chats', 'Chats list'],
    ['/profile', 'My profile'],
    ['/feed', 'Feed'],
    ['/feed/saved', 'Feed - saved posts'],
    ['/college', 'College Hub'],
    ['/events', 'Events'],
    ['/radar', 'Radar'],
    ['/gossip', 'Gossip'],
    ['/search', 'People search'],
    ['/club-access', 'Club access request'],
    ['/verify/request', 'Verification request'],
    ['/settings', 'Settings'],
    ['/settings/safety', 'Safety centre'],
    ['/settings/privacy', 'Privacy settings'],
  ]) {
    await both(a, path, title);
  }
  // A club page and a post, when the College Hub links to any.
  await attempt(async () => {
    await a.goto('/college');
    await a.waitForTimeout(1500);
    for (const tab of await a.getByRole('tab').all()) {
      const name = ((await tab.textContent()) ?? 'tab').trim();
      await tab.click().catch(() => {});
      await snap(a, 'web-desktop', `College Hub - ${name} tab`);
    }
    const club = a.locator('a[href^="/clubs/"]').first();
    if (await club.count()) {
      const href = /** @type {string} */ (await club.getAttribute('href'));
      await both(a, href, 'Club page');
    }
  }, 'college tabs');
  await attempt(async () => {
    await a.goto('/feed');
    const post = a.locator('a[href^="/feed/posts/"]').first();
    if (await post.count()) {
      const href = /** @type {string} */ (await post.getAttribute('href'));
      await both(a, href, 'Feed post');
    }
  }, 'feed post');
  await attempt(async () => {
    await a.goto('/events');
    await a.waitForTimeout(1200);
    const create = a.getByRole('button', { name: /Create|Host|New event/ }).first();
    if (await create.isVisible().catch(() => false)) {
      await create.click();
      await snap(a, 'web-desktop', 'Events - create event');
      await a.keyboard.press('Escape');
    }
  }, 'events create');
  await attempt(async () => {
    await a.goto('/gossip');
    await a.waitForTimeout(1200);
    const write = a.getByRole('button', { name: /Write|New post|Post/ }).first();
    if (await write.isVisible().catch(() => false)) {
      await write.click();
      await snap(a, 'web-desktop', 'Gossip - write a post');
      await a.keyboard.press('Escape');
    }
  }, 'gossip write');
  await attempt(async () => {
    await a.goto('/profile');
    await a.waitForTimeout(1200);
    const edit = a.getByRole('button', { name: /Edit/ }).first();
    if (await edit.isVisible().catch(() => false)) {
      await edit.click();
      await snap(a, 'web-desktop', 'Edit profile');
    }
  }, 'edit profile');

  // --- Admin: sign-in and every panel ----------------------------------------------------
  await attempt(async () => {
    const ctx = await browser.newContext({
      baseURL: process.env.E2E_ADMIN_URL,
      viewport: DESKTOP,
      deviceScaleFactor: 1,
    });
    const staff = await ctx.newPage();
    await staff.goto('/');
    await expect(staff.getByRole('textbox', { name: 'Staff email' })).toBeVisible();
    await snap(staff, 'admin', 'Admin sign in');
    const admin = ADMIN();
    await staff.getByRole('textbox', { name: 'Staff email' }).fill(admin.email);
    await staff.getByLabel('Password').fill(admin.password);
    await staff.getByRole('textbox', { name: 'Authenticator code' }).fill(totp(admin.totpSecret));
    await staff.getByRole('button', { name: 'Sign in' }).click();
    const nav = staff.getByRole('navigation');
    await nav.waitFor({ timeout: 20_000 });
    const buttons = await nav.getByRole('button').all();
    /** @type {string[]} */
    const names = [];
    for (const b of buttons) names.push(((await b.textContent()) ?? '').trim());
    console.log(`[tour] admin panels: ${names.length}`);
    for (const [i, name] of names.entries()) {
      await attempt(async () => {
        await nav.getByRole('button').nth(i).click();
        await snap(staff, 'admin', `Admin - ${name || `panel ${i + 1}`}`, { wait: 1500 });
        // Open the first row's detail when the panel has one.
        const open = staff.getByRole('button', { name: 'Open' }).first();
        if (i < 3 && (await open.isVisible().catch(() => false))) {
          await open.click();
          await snap(staff, 'admin', `Admin - ${name} - detail`);
        }
      }, `admin panel ${name}`);
    }
    await ctx.close();
  }, 'admin');

  // --- Mobile app (Expo web export, phone size) ------------------------------------------
  if (MOBILE()) {
    await attempt(async () => {
      const ctx = await browser.newContext({
        baseURL: MOBILE(),
        viewport: PHONE,
        deviceScaleFactor: 2,
        hasTouch: true,
        colorScheme: SCHEME,
      });
      const me = await ctx.newPage();
      await me.goto('/');
      const start = me
        .getByRole('button', { name: /Get started|I already have an account/ })
        .first();
      const field = me.getByLabel('College email', { exact: true });
      await expect(start.or(field).first()).toBeVisible({ timeout: 30_000 });
      await snap(me, 'mobile', 'Mobile - welcome', { fullPage: false });
      if (await start.isVisible()) await start.click();
      await field.fill(ananya.email);
      await snap(me, 'mobile', 'Mobile - sign in', { fullPage: false });
      const before = await codeCount();
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect.poll(() => codeAfter(before), { timeout: 15_000 }).not.toBeNull();
      await me.getByLabel('Six-digit code', { exact: true }).fill(String(await codeAfter(before)));
      await snap(me, 'mobile', 'Mobile - enter code', { fullPage: false });
      await me.getByRole('button', { name: 'Continue', exact: true }).click();
      const tabs = me.getByText('Discover', { exact: true }).first();
      await expect(async () => {
        if (await tabs.isVisible()) return;
        const done = me.getByRole('button', { name: 'Start discovering' });
        const finish = me.getByRole('button', { name: 'Finish and start discovering' });
        const next = me.getByRole('button', { name: 'Continue', exact: true });
        const skip = me.getByRole('button', { name: 'Skip', exact: true });
        const nobody = me.getByRole('radio', { name: /^Nobody/ });
        if (await done.isVisible()) await done.click({ timeout: 2000 });
        else if (await finish.isVisible()) {
          if ((await nobody.count()) > 0 && !(await nobody.isChecked()))
            await nobody.click({ timeout: 2000 });
          if (await finish.isEnabled()) await finish.click({ timeout: 2000 });
        } else if (await skip.isVisible()) await skip.click({ timeout: 2000 });
        else if (await next.isVisible()) await next.click({ timeout: 2000 });
        await expect(tabs).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 60_000 });
      await snap(me, 'mobile', 'Mobile - discover', { fullPage: false });
      for (const [path, title] of [
        ['/matches', 'Matches'],
        ['/chats', 'Chats'],
        ['/profile', 'My profile'],
        ['/settings', 'Settings'],
        ['/feed', 'Feed'],
        ['/college', 'College Hub'],
        ['/events', 'Events'],
        ['/radar', 'Radar'],
        ['/gossip', 'Gossip'],
        ['/search', 'Search'],
        ['/club-access', 'Club access'],
        ['/club-guidelines', 'Club guidelines'],
        ['/safety-help', 'Safety help'],
      ]) {
        await attempt(async () => {
          await me.goto(path);
          await snap(me, 'mobile', `Mobile - ${title}`, { fullPage: false, wait: 2500 });
        }, `mobile ${path}`);
      }
      await attempt(async () => {
        await me.goto('/chats');
        await me.waitForTimeout(2000);
        await me
          .getByRole('button', { name: /^Arjun/ })
          .first()
          .click();
        await snap(me, 'mobile', 'Mobile - chat', { fullPage: false, wait: 2000 });
      }, 'mobile chat');
      await ctx.close();
    }, 'mobile');
  }

  for (const who of [ananya, arjun, rohan]) await who.context.close().catch(() => {});
});
