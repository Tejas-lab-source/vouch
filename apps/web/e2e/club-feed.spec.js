// @ts-check
import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { onboard, SHOTS } from './flows.js';

const ADMIN = () => JSON.parse(/** @type {string} */ (process.env.E2E_ADMIN));

/** RFC 4648 base32 → bytes. @param {string} text */
function base32(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of text) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

/** The current TOTP code. @param {string} secret */
function totp(secret) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 0x0f;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/**
 * Runs a panel action on the row that contains `text`, with a note, and waits for its audit entry.
 * @param {import('@playwright/test').Page} page @param {RegExp} panel @param {string} text
 * @param {string} action @param {string} note
 */
async function act(page, panel, text, action, note) {
  await page.getByRole('navigation').getByRole('button', { name: panel }).click();
  const row = page.getByRole('row').filter({ hasText: text }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole('button', { name: action, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').first().fill(note);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByRole('status')).toContainText('by E2E Admin', { timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
}

// Phase 25: this flow runs on the classic feed (feed.v2 off, the default). The redesigned feed
// keeps the same semantics this spec relies on (role=article labelled by post-{id}, the club link,
// "More actions for this post" → "Report post" → "Report this post", the Feed nav link); they are
// checked under feed.v2 in feed-v2.spec.js.
test.describe.configure({ timeout: 300_000 });

test('club feed: request → approve → post → review → in the feed → reported → disabled at once', async ({
  browser,
}) => {
  // A student asks to post for a new club.
  const poster = await onboard(browser, { name: 'Ananya', gender: 'Woman', seeking: 'Man' });
  const p = poster.page;
  await p.goto('/settings');
  await p.getByRole('link', { name: /Get club access/ }).click();
  await expect(p.getByRole('heading', { name: 'Club access', exact: true })).toBeVisible();
  await p.getByRole('button', { name: 'A new club' }).click();
  await p.getByRole('textbox', { name: 'Club name' }).fill('Robotics Society');
  await p.getByRole('combobox', { name: 'Category' }).selectOption('tech');
  await p.getByRole('textbox', { name: 'Your role in the club' }).fill('Secretary');
  await p
    .getByRole('textbox', { name: /Instagram or website/ })
    .fill('https://www.instagram.com/robotics');
  await p.getByRole('textbox', { name: 'Faculty coordinator name' }).fill('Prof. Rao');
  await p
    .getByRole('textbox', { name: 'Faculty coordinator email' })
    .fill('rao@northfield.example.edu');
  await p.getByRole('checkbox', { name: /club posting guidelines/ }).check();
  // The send button turns from disabled to enabled with a short colour transition: check once
  // it has settled.
  await expect(p.getByRole('button', { name: 'Send request' })).toBeEnabled();
  await expect.poll(() => seriousViolations(p), { timeout: 5_000 }).toEqual([]);
  await p.screenshot({
    path: new URL('phase15b-web-club-access.png', SHOTS).pathname,
    fullPage: true,
  });
  await p.getByRole('button', { name: 'Send request' }).click();
  await expect(p.getByText('Waiting for review', { exact: true })).toBeVisible({ timeout: 15_000 });

  // Staff approve it in the admin console.
  const staff = await browser.newContext({
    baseURL: process.env.E2E_ADMIN_URL,
    deviceScaleFactor: 2,
  });
  const admin = await staff.newPage();
  await admin.goto('/');
  const creds = ADMIN();
  // A code is accepted once: another spec may have just used this window's code, so a refused
  // sign-in waits for the next 30-second window and tries again.
  await expect(async () => {
    if (await admin.getByRole('navigation').isVisible()) return;
    await admin.getByRole('textbox', { name: 'Staff email' }).fill(creds.email);
    await admin.getByLabel('Password').fill(creds.password);
    await admin.getByRole('textbox', { name: 'Authenticator code' }).fill(totp(creds.totpSecret));
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin.getByRole('navigation')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 75_000, intervals: [10_000] });
  await act(admin, /^Club access requests/, 'Secretary', 'Approve', 'Checked the club page.');

  // The poster sees the approval and posts an update (the first 3 go to review).
  await p.reload();
  await expect(p.getByText('Note from the Vouch team: Checked the club page.')).toBeVisible();
  await p.getByRole('link', { name: 'Post for this club' }).click();
  await p
    .getByRole('textbox', { name: 'Text' })
    .fill('Robotics night this Friday, Lab 2. All welcome!');
  await p.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(p.getByText('Sent for review. We will tell you when it is live.')).toBeVisible();
  await expect(p.getByText('In review', { exact: true })).toBeVisible();
  await act(admin, /^Club posts to review/, 'Robotics night', 'Approve', 'Fine.');
  await admin.screenshot({ path: new URL('phase15b-admin-post-review.png', SHOTS).pathname });

  // Another student sees it in the Feed tab: the club, never the poster.
  const reader = await onboard(browser, { name: 'Zubin', gender: 'Man', seeking: 'Woman' });
  const r = reader.page;
  await r.getByRole('navigation').getByRole('link', { name: 'Feed' }).click();
  const card = r.getByRole('article').filter({ hasText: 'Robotics night this Friday' });
  await expect(card).toBeVisible({ timeout: 45_000 });
  await expect(card.getByRole('link', { name: 'Robotics Society' })).toBeVisible();
  await expect(card).not.toContainText('Ananya');
  expect(await seriousViolations(r)).toEqual([]);
  await r.screenshot({ path: new URL('phase15b-web-feed.png', SHOTS).pathname, fullPage: true });
  const postId = await card.getAttribute('aria-labelledby').then((id) => id?.replace('post-', ''));

  // Reported as an intimate image: disabled at once, pending review.
  await card.getByRole('button', { name: 'More actions for this post' }).click();
  await r.getByRole('button', { name: /Report post/ }).click();
  const report = r.getByRole('dialog', { name: 'Report this post' });
  await report.getByRole('radio', { name: 'Private or intimate photo of someone' }).check();
  await report.getByRole('button', { name: 'Send report' }).click();
  await expect(report.getByText(/Our team will review it/)).toBeVisible();
  await r.goto(`/feed/posts/${postId}`);
  await expect(r.getByText('This post is not available.')).toBeVisible({ timeout: 30_000 });
  // The poster's tools show it hidden.
  await p.reload();
  await expect(p.getByText('Hidden', { exact: true })).toBeVisible({ timeout: 30_000 });
  // Staff see the report on the post (no person named) in the content reports panel.
  await admin
    .getByRole('navigation')
    .getByRole('button', { name: /^Reports on club posts/ })
    .click();
  await expect(admin.getByRole('row').filter({ hasText: 'intimate_image' }).first()).toBeVisible();

  await staff.close();
  await poster.context.close();
  await reader.context.close();
});
