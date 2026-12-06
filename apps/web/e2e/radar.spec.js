// @ts-check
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
 * The first-use flow in the owner's order, with an explicit visibility choice.
 * @param {import('@playwright/test').Page} page @param {'All students' | 'Only my matches'} visibility @param {'mark' | 'skip'} zone
 */
async function consentFlow(page, visibility, zone) {
  await radarTab(page).click();
  await expect(page.getByRole('heading', { name: 'Radar', level: 1 })).toBeVisible();
  await expect(page.getByText(/never shows a map/i)).toBeVisible();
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
}

/** @param {import('@playwright/test').Page} page @param {string} name */
const dot = (page, name) => page.getByRole('button', { name: `${name}, ` }).first();

test('Radar: consent, session, bands, wave, mutual wave → match → chat, hide, hidden, restricted, denied, withdraw', async ({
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

  // 1. Consent flow for both, explicit visibility; A skips the zone, B marks one elsewhere later.
  await consentFlow(a.page, 'All students', 'skip');
  await expect(a.page.getByRole('button', { name: 'Hide me now' })).toBeVisible({
    timeout: 20_000,
  });
  await consentFlow(b.page, 'All students', 'skip');
  await expect(b.page.getByRole('button', { name: 'Hide me now' })).toBeVisible({
    timeout: 20_000,
  });

  // 2. Each sees the other as a dot inside a labelled ring, and the list view alternative.
  await a.page.reload();
  await expect(dot(a.page, 'Radarb')).toBeVisible({ timeout: 30_000 });
  await expect(a.page.getByText('Very close').first()).toBeVisible();
  await expectNoDistances(a.page);
  await a.page.getByRole('button', { name: 'List view' }).click();
  await expect(a.page.getByRole('heading', { name: 'People on Radar' })).toBeVisible();
  await a.page.getByRole('button', { name: 'Radar view' }).click();
  // The band filter hides everyone outside the chosen ring (client-side).
  await a.page.getByRole('button', { name: 'Everyone' }).click();
  await expect(a.page.getByRole('button', { name: 'Everyone' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // 3. A waves: the card shows "Waved" at once; nothing tells B.
  await dot(a.page, 'Radarb').click();
  const dialog = a.page.getByRole('dialog');
  await expect(dialog.getByText(/Very close|Nearby|Around/).first()).toBeVisible();
  await expect(
    dialog.getByText('Active recently').or(dialog.getByText('Active now')),
  ).toBeVisible();
  await expectNoDistances(a.page);
  await dialog.getByRole('button', { name: /Wave/ }).click();
  await expect(dialog.getByRole('button', { name: 'Waved' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  // 4. B reloads: no match yet, nothing about the wave. B waves back → a normal match.
  await b.page.reload();
  await expect(dot(b.page, 'Radara')).toBeVisible({ timeout: 30_000 });
  await expect(b.page.getByText(/matched/i)).toHaveCount(0);
  await dot(b.page, 'Radara').click();
  await b.page.getByRole('dialog').getByRole('button', { name: /Wave/ }).click();
  await expect(b.page.getByRole('dialog').getByRole('button', { name: 'Waved' })).toBeVisible();
  await b.page.reload();
  await dot(b.page, 'Radara').click();
  const openChat = b.page.getByRole('dialog').getByRole('link', { name: 'Matched · Open chat' });
  await expect(openChat).toBeVisible({ timeout: 20_000 });
  await openChat.click();
  await expect(b.page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);

  // 5. Hide me now ends the session at once.
  await a.page.reload();
  await a.page.getByRole('button', { name: 'Hide me now' }).click();
  await expect(a.page.getByRole('button', { name: 'Start Radar' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(a.page.getByText(/Radar ends in/)).toHaveCount(0);

  // 6. Hidden: a private zone where B stands. One generic message; nothing says why.
  await b.page.goto('/settings');
  await b.page.getByRole('button', { name: 'Mark current location as private' }).click();
  await expect(b.page.getByText('Marked as private.')).toBeVisible({ timeout: 15_000 });
  await radarTab(b.page).click();
  await b.page.reload();
  await expect(b.page.getByText('You are not being shown right now.')).toBeVisible({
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

  // 9. Withdraw consent: confirmed, ends the session, and Radar asks for consent again.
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
