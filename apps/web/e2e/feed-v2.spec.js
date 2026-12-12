// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { BASE, onboard, SHOTS } from './flows.js';
import { codeAfter, codeCount } from './stack.js';

/**
 * Phase 25: the redesigned Feed (flag `feed.v2`, off by default). Content comes from the demo
 * data script (clubs, club posts and events, student events, gossip) built around one member;
 * the demo clubs are switched to ordinary clubs here so stories and suggestions include them.
 */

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

/** The demo data script (a computed path keeps the API's types out of the web typecheck). */
const demoScript = () => import(new URL('../../api/scripts/demo-data.js', import.meta.url).href);

/** feed.v2 for the redesign; onboarding.v2 so a new sign-up stays a pending profile (Phase 24). */
const FLAGS = ['feed.v2', 'onboarding.v2'];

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

test.describe.configure({ timeout: 360_000 });

test.afterAll(async () => {
  const demo = await demoScript();
  await withDb((sql) => demo.removeDemoRows(sql));
  await setFlags(false);
});

test('Phase 25 feed: For You, tabs, a story, like, follow, double-tap tea, the event sheet; a pending profile sees locked actions', async ({
  browser,
}) => {
  const viewer = await onboard(browser, { name: 'Feeda', gender: 'Woman', seeking: 'Man' });
  const demo = await demoScript();
  await withDb(async (sql) => {
    const [row] = await sql`SELECT user_id FROM profiles.profiles WHERE name = 'Feeda'
      ORDER BY created_at DESC LIMIT 1`;
    const member = await demo.findViewer(sql, demo.demoIds().all, row.user_id);
    const rows = demo.buildDemoRows(member, new Date());
    await demo.insertDemoRows(sql, rows);
    await sql`UPDATE clubs.clubs SET demo = false WHERE id = ANY(${rows.clubs.map((/** @type {any} */ c) => c.id)}::uuid[])`;
  });
  await setFlags(true);

  const page = viewer.page;
  // The demo matches may open a "new match" dialog on Discover: go to the Feed by its link's URL.
  await page.goto('/feed');
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Feed' }).first(),
  ).toHaveAttribute('href', '/feed');
  const tabs = page.getByRole('tablist', { name: 'Feed sections' });
  await expect(tabs).toBeVisible({ timeout: 30_000 });
  for (const name of ['For You', 'Events', 'Clubs', 'Gossip']) {
    await expect(tabs.getByRole('tab', { name })).toBeVisible();
  }
  await expect(tabs.getByRole('tab', { name: 'For You' })).toHaveAttribute('aria-selected', 'true');

  // For You mixes club posts, events and tea; a club post names the club, never a person.
  const post = page.getByRole('article').filter({ hasText: 'DSA practice sessions' });
  await expect(post).toBeVisible({ timeout: 30_000 });
  await expect(post.getByRole('link', { name: 'Code Circle (demo)' })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Evening chai' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Around campus' })).toBeVisible();
  await expect.poll(() => seriousViolations(page), { timeout: 5_000 }).toEqual([]);
  await page.screenshot({ path: new URL('phase25-web-feed.png', SHOTS).pathname });

  // Like: the count, never who.
  const like = post.getByRole('button', { name: 'Like' });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(post.getByText('1 like')).toBeVisible();

  // Follow from the right rail: every card of that club shows Following.
  const rail = page.getByRole('complementary', { name: 'Around campus' });
  await rail.getByRole('button', { name: 'Follow Code Circle (demo)' }).click();
  await expect(post.getByRole('button', { name: 'Following Code Circle (demo)' })).toBeVisible();

  // The report menu keeps the Phase 15B semantics.
  await post.getByRole('button', { name: 'More actions for this post' }).click();
  await page.getByRole('button', { name: /Report post/ }).click();
  const report = page.getByRole('dialog', { name: 'Report this post' });
  await expect(report).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();

  // A story: the ring is new until opened; the viewer is a labelled dialog.
  const stories = page.getByRole('navigation', { name: 'Stories' });
  await stories.getByRole('button', { name: /Code Circle \(demo\).*new/ }).click();
  const viewerDialog = page.getByRole('dialog', { name: /Code Circle/ });
  await expect(viewerDialog).toBeVisible();
  await expect(viewerDialog.getByRole('button', { name: 'Close story' })).toBeVisible();
  await expect.poll(() => seriousViolations(page), { timeout: 5_000 }).toEqual([]);
  await page.screenshot({ path: new URL('phase25-web-story.png', SHOTS).pathname });
  await viewerDialog.getByRole('button', { name: 'Close story' }).click();
  await expect(
    stories.getByRole('button', { name: 'Code Circle (demo)', exact: true }),
  ).toBeVisible();

  // Gossip tab: double-tap gives ☕; no author anywhere.
  await tabs.getByRole('tab', { name: 'Gossip' }).click();
  await expect(tabs.getByRole('tab', { name: 'Gossip' })).toHaveAttribute('aria-selected', 'true');
  const tea = page.getByRole('article').filter({ hasText: 'Library AC finally fixed' });
  await expect(tea).toBeVisible({ timeout: 30_000 });
  await tea.locator('.v-gradient-card').dblclick();
  await expect(tea.getByRole('button', { name: /^Coffee:/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.screenshot({ path: new URL('phase25-web-gossip-tab.png', SHOTS).pathname });

  // Events tab → a student event opens the join flow in a sheet, with area and city only.
  await tabs.getByRole('tab', { name: 'Events' }).click();
  const event = page.getByRole('article').filter({ hasText: 'Evening chai' });
  await expect(event).toBeVisible({ timeout: 30_000 });
  await expect(event).not.toContainText('central lawn');
  await event.getByRole('button', { name: 'Request to join' }).click();
  const sheet = page.getByRole('dialog', { name: 'Event' });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(/\/feed$/);
  await sheet.getByRole('button', { name: 'Ask to join' }).click();
  // A high-risk event asks for the safety tips first; this low-risk demo event auto-approves.
  const outcome = sheet.getByText(/Before you ask to join|Request sent|You're going/).first();
  await expect(outcome).toBeVisible();
  if (await sheet.getByText('Before you ask to join').isVisible()) {
    await sheet.getByLabel('I have read these tips').check();
    await sheet.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(sheet.getByText('Request sent. The host decides.')).toBeVisible();
  await expect.poll(() => seriousViolations(page), { timeout: 5_000 }).toEqual([]);
  await page.screenshot({ path: new URL('phase25-web-event-sheet.png', SHOTS).pathname });
  await page.keyboard.press('Escape');

  // A pending profile (Phase 24) reads the feed but cannot like or follow.
  const context = await browser.newContext({ baseURL: BASE() });
  const pending = await context.newPage();
  await pending.goto('/');
  await pending
    .getByRole('textbox', { name: 'College email' })
    .fill(`e2e-p25-${Date.now()}@northfield.example.edu`);
  const before = await codeCount();
  await pending.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await pending
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await pending.getByRole('button', { name: 'Continue' }).click();
  await pending.getByRole('textbox', { name: 'First name' }).fill('Pia');
  await pending.getByLabel('Date of birth').fill('2004-04-12');
  await pending.getByLabel(/I agree to the privacy notice/).check();
  await pending.getByRole('button', { name: 'Create my account' }).click();
  await expect(pending.getByRole('heading', { name: 'Complete your profile' })).toBeVisible({
    timeout: 20_000,
  });
  await pending.goto('/feed');
  const locked = pending.getByRole('article').filter({ hasText: 'DSA practice sessions' });
  await expect(locked).toBeVisible({ timeout: 30_000 });
  const lockedLike = locked.getByRole('button', { name: 'Like' });
  await expect(lockedLike).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled still takes a press (to explain why); Playwright needs force for that.
  await lockedLike.click({ force: true });
  await expect(locked.getByText('Complete your profile to like posts.')).toBeVisible();
  await expect(locked.getByText('1 like')).toBeVisible();
  const lockedFollow = locked.getByRole('button', { name: /Follow Code Circle/ });
  await expect(lockedFollow).toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => seriousViolations(pending), { timeout: 5_000 }).toEqual([]);
  await pending.screenshot({ path: new URL('phase25-web-pending.png', SHOTS).pathname });

  await context.close();
  await viewer.context.close();
});
