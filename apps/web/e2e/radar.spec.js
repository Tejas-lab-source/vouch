// @ts-check
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { onboard } from './flows.js';

/** Two spots about 90 m apart on a campus, and one far away (never used for a result). */
const SPOT_A = { latitude: 12.97162, longitude: 77.59463 };
const SPOT_B = { latitude: 12.97212, longitude: 77.59503 };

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

/** A number with a length unit. */
const DISTANCE = /\b\d+\s?(?:km|meters?|metres?|miles?|ft|feet|m)\b/i;

/** Nothing in the page reads as a distance, a count of people, or a direction. @param {import('@playwright/test').Page} page */
async function expectNoDistances(page) {
  const text = await page.evaluate(() => globalThis.document.body.innerText);
  expect(text).not.toMatch(DISTANCE);
  expect(text).not.toMatch(/people (nearby|around|close)|\d+ (people|students|others)|away/i);
  const labels = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll('[aria-label]')]
      .map((e) => e.getAttribute('aria-label'))
      .join(' | '),
  );
  expect(labels).not.toMatch(DISTANCE);
}

/** @param {import('@playwright/test').Page} page */
const radarTab = (page) => page.getByRole('link', { name: 'Radar', exact: true }).first();

/**
 * The first-use flow in the owner's order, with an explicit visibility choice. Phase 29: the
 * explainer is the draft-2 consent text, and agreeing turns Radar ON.
 * @param {import('@playwright/test').Page} page @param {'All students' | 'Only my matches'} visibility @param {'mark' | 'skip'} zone
 */
async function consentFlow(page, visibility, zone) {
  await radarTab(page).click();
  await expect(page.getByRole('heading', { name: 'Radar', level: 1 })).toBeVisible();
  await expect(page.getByText(/about once a minute, only while this tab is open/i)).toBeVisible();
  await expect(page.getByText(/switches itself off after 12 hours/i)).toBeVisible();
  await expect(page.getByText(/campus map shows only how busy named areas are/i)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Nothing is preselected and Continue is disabled until a choice is made.
  await expect(page.getByRole('radio', { name: /Only my matches/ })).not.toBeChecked();
  await expect(page.getByRole('radio', { name: /All students/ })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByRole('radio', { name: visibility }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Allow location' }).click();
  await expect(page.getByRole('heading', { name: /private zone/i })).toBeVisible({
    timeout: 15_000,
  });
  await page
    .getByRole('button', { name: zone === 'mark' ? 'Mark this place as private' : 'Skip for now' })
    .click();
  await page.getByRole('checkbox', { name: /I agree to Radar/ }).check();
  await page.getByRole('button', { name: 'Agree and turn on Radar' }).click();
  await expect(page.getByRole('switch', { name: 'Radar' })).toBeChecked({ timeout: 20_000 });
}

/** A UUIDv7, like the ids the admin console makes (the API answers only with v7 ids). */
function uuid7() {
  const hex = Date.now().toString(16).padStart(12, '0') + randomBytes(10).toString('hex');
  const v = `${hex.slice(0, 12)}7${hex.slice(13, 16)}${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 32)}`;
  return `${v.slice(0, 8)}-${v.slice(8, 12)}-${v.slice(12, 16)}-${v.slice(16, 20)}-${v.slice(20, 32)}`;
}

/** The cluster of a person's campus (for a staff-named area). @param {string} name */
const clusterOf = (name) =>
  withDb(async (sql) => {
    const [row] = await sql`SELECT c.cluster_id FROM profiles.candidates_v c
      JOIN profiles.profiles p ON p.user_id = c.user_id
      WHERE p.name = ${name} ORDER BY p.created_at DESC LIMIT 1`;
    return /** @type {string} */ (row.cluster_id);
  });

test('Radar 2.0: consent, ON, Start Searching, like, Incoming Likes, like back → match → chat, map, OFF, hidden, restricted, denied, withdraw', async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const a = await onboard(browser, { name: 'Radara', gender: 'Woman', seeking: 'Man' });
  const b = await onboard(browser, { name: 'Radarb', gender: 'Man', seeking: 'Woman' });
  const c = await onboard(browser, { name: 'Radarc', gender: 'Woman', seeking: 'Man' });
  await a.context.grantPermissions(['geolocation']);
  await a.context.setGeolocation(SPOT_A);
  await b.context.grantPermissions(['geolocation']);
  await b.context.setGeolocation(SPOT_B);

  // Staff named one public area where A and B stand (the admin console's job; here in SQL).
  const cluster = await clusterOf('Radara');
  await withDb(
    (sql) => sql`INSERT INTO radar.campus_areas (id, cluster_id, name, cells)
      VALUES (${uuid7()}, ${cluster}, 'Library', ${['tdr1v9']})`,
  );

  // 1. Consent flow for both, explicit visibility: Radar is ON and they become findable.
  await consentFlow(a.page, 'All students', 'skip');
  await expect(a.page.getByText('Students around you can find you.')).toBeVisible({
    timeout: 30_000,
  });
  await expect(a.page.getByText(/Switches off by itself in 1[12] h/)).toBeVisible();
  await expect(a.page.getByText(/only while this tab is open/i)).toBeVisible();
  await consentFlow(b.page, 'All students', 'skip');
  await expect(b.page.getByText('Students around you can find you.')).toBeVisible({
    timeout: 30_000,
  });

  // 2. The campus map: the named area with a level, never a person or a number.
  await expect(a.page.getByRole('img', { name: /Campus map/ })).toBeVisible({ timeout: 20_000 });
  await expect(a.page.getByText('Library: Quiet')).toBeVisible();

  // 3. B searches: A's card with a band, nothing finer. B likes A; the deck is done.
  await b.page.getByRole('button', { name: 'Start Searching' }).click();
  await expect(b.page.getByRole('heading', { name: /Radara/ })).toBeVisible({ timeout: 30_000 });
  await expect(b.page.getByText(/^(Very close|Nearby|Around)$/).first()).toBeVisible();
  await expectNoDistances(b.page);
  await b.page.getByRole('button', { name: 'Like', exact: true }).click();
  await expect(b.page.getByText('That is everyone for now.')).toBeVisible({ timeout: 15_000 });

  // 4. A sees B in Matches → "Liked you on Radar" (no time, no place), likes back → match → chat.
  await a.page.goto('/matches');
  await expect(a.page.getByRole('heading', { name: 'Liked you on Radar' })).toBeVisible({
    timeout: 20_000,
  });
  await expectNoDistances(a.page);
  await a.page.getByRole('button', { name: /Radarb/ }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: 'Like', exact: true }).click();
  // The app's one match moment (also what the socket event opens): shown once, not twice.
  const matched = a.page.getByRole('dialog', { name: 'It’s a match!' });
  await expect(matched).toBeVisible({ timeout: 15_000 });
  await expect(a.page.getByRole('dialog', { name: 'It’s a match!' })).toHaveCount(1);
  await matched.getByRole('button', { name: 'Send a message' }).click();
  await expect(a.page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);
  // B, still on Radar, hears about it from the socket: the same match moment.
  const bMatched = b.page.getByRole('dialog', { name: 'It’s a match!' });
  await expect(bMatched).toBeVisible({ timeout: 20_000 });
  await bMatched.getByRole('button', { name: 'Keep discovering' }).click();

  // 5. A turns Radar OFF: confirmed at once, and B's next search no longer finds A.
  await a.page.goto('/radar');
  // The switch follows the server (it flips once Radar is really off), so click, then check.
  await a.page.getByRole('switch', { name: 'Radar' }).click();
  await expect(a.page.getByRole('switch', { name: 'Radar' })).not.toBeChecked({ timeout: 15_000 });
  await expect(a.page.getByText('Radar is off. Your live position was deleted.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(a.page.getByText('Turn Radar on to search.')).toBeVisible();
  await b.page.getByRole('button', { name: 'Search again' }).click();
  await expect(b.page.getByText('Nobody new around you right now.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(b.page.getByRole('heading', { name: /Radara/ })).toHaveCount(0);

  // 6. Hidden: a private zone where B stands. One generic message; nothing says why.
  await b.page.goto('/settings');
  await b.page.getByRole('button', { name: 'Mark current location as private' }).click();
  await expect(b.page.getByText('Marked as private.')).toBeVisible({ timeout: 15_000 });
  await radarTab(b.page).click();
  await b.page.reload();
  await expect(b.page.getByText('You are not being shown right now.').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(b.page.getByText(/private|zone|freeze|frozen|limit/i)).toHaveCount(0);

  // 7. Restricted: staff restrict Radar for A (here directly in the database; the admin
  //    routes are covered by the API tests). A generic message plus a way to contact support.
  await withDb(async (sql) => {
    const [row] =
      await sql`SELECT user_id FROM profiles.profiles WHERE name = 'Radara' ORDER BY created_at DESC LIMIT 1`;
    await sql`INSERT INTO safety.feature_restrictions (id, user_id, feature, source, trigger, reason, created_by)
      VALUES (gen_random_uuid(), ${row.user_id}, 'radar', 'admin', 'admin', 'e2e', ${row.user_id})`;
  });
  await a.page.reload();
  await radarTab(a.page).click();
  await expect(a.page.getByText('Radar is not available for your account right now.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(a.page.getByRole('link', { name: 'Contact support' })).toBeVisible();

  // 8. Permission denied (C has no location permission): how to enable it is shown.
  await consentFlowUntilPermission(c.page);
  await c.page.getByRole('button', { name: 'Allow location' }).click();
  await expect(c.page.getByText('Location is turned off for Vouch.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(c.page.getByText(/allow location for Vouch in your browser/i)).toBeVisible();

  // 9. Withdraw consent: confirmed, turns Radar off, and Radar asks for consent again.
  await b.page.goto('/settings');
  await b.page.getByRole('button', { name: 'Withdraw Radar consent' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: 'Withdraw and delete' }).click();
  await expect(b.page.getByText('Radar consent withdrawn.')).toBeVisible({ timeout: 15_000 });
  await radarTab(b.page).click();
  await expect(b.page.getByRole('button', { name: 'Continue' })).toBeVisible();

  await Promise.all([a.context.close(), b.context.close(), c.context.close()]);
});

/** @param {import('@playwright/test').Page} page */
async function consentFlowUntilPermission(page) {
  await radarTab(page).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('radio', { name: /Only my matches/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
}
