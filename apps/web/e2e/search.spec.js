// @ts-check
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { onboard } from './flows.js';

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

/** @param {import('@playwright/test').Page} page */
const searchTab = (page) => page.getByRole('link', { name: 'Search', exact: true }).first();

/**
 * Types a name and searches. @param {import('@playwright/test').Page} page @param {string} name
 */
async function searchName(page, name) {
  await page.getByRole('searchbox', { name: 'First name' }).fill(name);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
}

test('onboarding asks who can find you; search by name + college + year, like, like back, match, chat; hidden people and short queries', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  // Two people who may find each other, and one who chose Nobody.
  const a = await onboard(browser, {
    name: 'Zarina',
    gender: 'Woman',
    seeking: 'Man',
    discoverability: 'My college',
  });
  const b = await onboard(browser, {
    name: 'Qadir',
    gender: 'Man',
    seeking: 'Woman',
    discoverability: 'My college',
  });
  const hidden = await onboard(browser, {
    name: 'Ximena',
    gender: 'Man',
    seeking: 'Woman',
    discoverability: 'Nobody',
  });
  await hidden.context.close();
  await withDb(
    (sql) => sql`UPDATE identity.users SET grad_year = 2030
      WHERE id IN (SELECT user_id FROM profiles.profiles WHERE name IN ('Zarina', 'Qadir', 'Ximena'))`,
  );

  // Short searches are refused with a hint, before any request.
  await searchTab(a.page).click();
  await expect(a.page.getByRole('heading', { name: 'Find someone', level: 1 })).toBeVisible();
  await searchName(a.page, 'Qa');
  await expect(
    a.page.getByText('Enter at least 3 letters of a first name, or choose at least 2 filters.'),
  ).toBeVisible();

  // Name + college + year.
  await a.page.getByRole('button', { name: 'Filters' }).click();
  await a.page.getByLabel('College', { exact: true }).selectOption({ index: 1 });
  await a.page.getByLabel('Graduation year').selectOption('2030');
  await searchName(a.page, 'Qadir');
  const card = a.page.getByRole('listitem').filter({ hasText: 'Qadir' }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  // The result is a card with a single action: Like. No total, no rank, no reason.
  const bodyText = await a.page.evaluate(() => globalThis.document.body.innerText);
  expect(bodyText).not.toMatch(/\b\d+ (results|people|matches)\b|results found/i);
  await card.getByRole('button', { name: 'Like', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Liked' })).toBeDisabled();

  // The other person finds her and likes back through Search: a match.
  await searchTab(b.page).click();
  await searchName(b.page, 'Zarina');
  const back = b.page.getByRole('listitem').filter({ hasText: 'Zarina' }).first();
  await expect(back).toBeVisible({ timeout: 15_000 });
  await back.getByRole('button', { name: 'Like', exact: true }).click();
  const moment = b.page.getByRole('dialog', { name: 'It’s a match!' });
  await expect(moment).toBeVisible({ timeout: 15_000 });
  await moment.getByRole('button', { name: 'Keep discovering' }).click();
  await searchName(b.page, 'Zarina');
  await b.page
    .getByRole('listitem')
    .filter({ hasText: 'Zarina' })
    .first()
    .getByRole('link', { name: 'Matched · Open chat' })
    .click();
  await expect(b.page.getByRole('heading', { name: 'Zarina', exact: true })).toBeVisible();

  // The first person sees the match moment too; dismiss it.
  const theirs = a.page.getByRole('dialog', { name: 'It’s a match!' });
  await expect(theirs).toBeVisible({ timeout: 15_000 });
  await theirs.getByRole('button', { name: 'Keep discovering' }).click();

  // Someone who chose Nobody cannot be found, and "no results" reads the same as for a name
  // that nobody has.
  await searchTab(a.page).click();
  await searchName(a.page, 'Ximena');
  await expect(a.page.getByText('No one found')).toBeVisible({ timeout: 15_000 });
  const hiddenText = await a.page.getByText('No one found').locator('..').innerText();
  await searchName(a.page, 'Zzyzxqua');
  await expect(a.page.getByText('No one found')).toBeVisible();
  expect(await a.page.getByText('No one found').locator('..').innerText()).toBe(hiddenText);

  // Settings: the choice is shown and changeable.
  await a.page.goto('/settings');
  await expect(a.page.locator('input[name="settings-search"][value="my_college"]')).toBeChecked();
  const nobody = a.page.locator('input[name="settings-search"][value="nobody"]');
  await nobody.click();
  await expect(nobody).toBeChecked();
  // Effective at once: the other person no longer finds her.
  await searchTab(b.page).click();
  await searchName(b.page, 'Zarina');
  await expect(b.page.getByRole('listitem').filter({ hasText: 'Zarina' })).toHaveCount(0);
  await a.context.close();
  await b.context.close();
});
