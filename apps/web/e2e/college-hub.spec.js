// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { onboard, SHOTS } from './flows.js';

/**
 * Phase 26: the "🎓 Your College" chip, the College Hub, the club directory and a club page
 * (flags `college_hub.v1` and `clubs.v1`, on in this stack). The clubs come from the dev seed
 * (`scripts/clubs-dev-seed.js`), placed at the college and campus of the person signed up here.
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

/** The dev seed (a computed path keeps the API's types out of the web typecheck). */
const seedScript = () =>
  import(new URL('../../api/scripts/clubs-dev-seed.js', import.meta.url).href);

test.describe.configure({ timeout: 240_000 });

test.afterAll(async () => {
  const seed = await seedScript();
  await withDb((sql) => seed.removeClubsSeed(sql));
});

test('Phase 26: chip → College Hub → club directory → club page and follow', async ({
  browser,
}) => {
  const viewer = await onboard(browser, { name: 'Hubbie', gender: 'Woman', seeking: 'Man' });
  const seed = await seedScript();
  await withDb(async (sql) => {
    const [me] = await sql`SELECT u.college_id, u.campus_id, p.cluster_id
      FROM identity.users u JOIN profiles.profiles p ON p.user_id = u.id
      WHERE p.name = 'Hubbie' ORDER BY u.created_at DESC LIMIT 1`;
    await seed.addClubsSeed(sql, new Date(), {
      collegeId: me.college_id,
      campusId: me.campus_id,
      clusterId: me.cluster_id,
    });
  });

  const page = viewer.page;
  await page.goto('/feed');
  const chip = page.getByRole('link', { name: /^Your College:/ });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: new URL('phase26-web-nav-chip.png', SHOTS).pathname });

  // The Hub: four sections, Clubs first.
  await chip.click();
  await expect(page).toHaveURL(/\/college$/);
  const sections = page.getByRole('tablist', { name: 'College Hub sections' });
  for (const name of ['Clubs', 'Events', 'Gossip', 'People']) {
    await expect(sections.getByRole('tab', { name })).toBeVisible();
  }
  await page.screenshot({ path: new URL('phase26-web-college-hub.png', SHOTS).pathname });

  // The directory: seven active seed clubs and the unclaimed one with "Claim this page".
  const coding = page.getByRole('link', { name: /Coding Ninjas JIIT \(dev\)/ });
  await expect(coding).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Quiz Club \(dev\)/ }).first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.screenshot({
    path: new URL('phase26-web-club-directory.png', SHOTS).pathname,
    fullPage: true,
  });

  // A club page: tabs, posts that never name their author, follow and the bell.
  await coding.click();
  await expect(
    page.getByRole('heading', { level: 1, name: /Coding Ninjas JIIT \(dev\)/ }),
  ).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Coding Ninjas JIIT (dev)' });
  for (const name of ['Posts', 'Events', 'Team', 'About']) {
    await expect(tabs.getByRole('tab', { name })).toBeVisible();
  }
  await expect(page.getByText(/DSA practice starts this Saturday/)).toBeVisible();
  await page.getByRole('button', { name: 'Follow' }).click();
  await expect(page.getByRole('button', { name: /Following/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tabs.getByRole('tab', { name: 'Team' }).click();
  await expect(page.getByText('President')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await tabs.getByRole('tab', { name: 'Posts' }).click();
  await page.screenshot({ path: new URL('phase26-web-club-page.png', SHOTS).pathname });
});
