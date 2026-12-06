// @ts-check
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { onboard } from './flows.js';

test.describe.configure({ timeout: 300_000 });

/** @param {import('@playwright/test').Page} page */
const tab = (page) => page.getByRole('link', { name: 'Gossip', exact: true }).first();

test('Gossip: consent, identity block with a reason, a clean post goes live, another student reacts and reports, delete', async ({
  browser,
}) => {
  const author = await onboard(browser, { name: 'Gossipwriter', gender: 'Woman', seeking: 'Man' });
  const reader = await onboard(browser, { name: 'Gossipreader', gender: 'Man', seeking: 'Woman' });
  const a = author.page;
  const r = reader.page;

  // The tab is there (the flag is on) and the first screen is the consent, not the composer.
  await tab(a).click();
  await expect(a.getByRole('heading', { name: /Gossip/, level: 1 })).toBeVisible();
  await expect(a.getByText(/Anonymous to students. Not anonymous to Vouch/)).toBeVisible();
  await expect(a.getByText(/DRAFT/)).toBeVisible();
  expect(await seriousViolations(a)).toEqual([]);
  await a.getByRole('checkbox', { name: 'I understand and agree' }).check();
  await a.getByRole('button', { name: 'I understand and agree' }).click();

  // The composer: chips, counter, a live hint, then a blocked post that names the rule only.
  await a.getByRole('button', { name: 'Share something' }).click();
  await expect(a.getByText('Post as')).toBeVisible();
  const nickname = a.locator('.w-gossip-chips button').first();
  await nickname.click();
  const box = a.getByRole('textbox', { name: 'What is on your mind?' });
  await box.fill('call me on 9876543210 after class');
  await expect(a.getByText('Phone numbers are not allowed.')).toBeVisible();
  await a.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(a.getByText(/Not posted: it has a phone number/)).toBeVisible();
  await a.getByRole('button', { name: 'Done' }).click();

  // A clean post: "Checking your post…" and then live.
  await a.locator('.w-gossip-chips button').first().click();
  await a
    .getByRole('textbox', { name: 'What is on your mind?' })
    .fill('The canteen samosas were unusually good today, whoever is cooking keep it up');
  await a.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(a.getByText(/Your post is live|Checking your post/).first()).toBeVisible();
  await expect(a.getByText('Your post is live.')).toBeVisible({ timeout: 60_000 });
  await a.getByRole('button', { name: 'Done' }).click();

  // The other student sees it with a nickname and no author, reacts, and reports it.
  await tab(r).click();
  await r.getByRole('checkbox', { name: 'I understand and agree' }).check();
  await r.getByRole('button', { name: 'I understand and agree' }).click();
  const card = r.getByRole('article').filter({ hasText: 'canteen samosas' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  expect(await card.innerText()).not.toMatch(/Gossipwriter/);
  await card.getByRole('button', { name: /^Fire/ }).click();
  await expect(card.getByRole('button', { name: /^Fire: 1/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await seriousViolations(r)).toEqual([]);
  await card.getByRole('button', { name: 'Report', exact: true }).click();
  await r.getByRole('dialog').getByRole('button', { name: 'False claim' }).click();
  await expect(r.getByText('canteen samosas')).toHaveCount(0);

  // The author sees it under My posts as Live, and deletes it; the reader no longer sees it.
  await a.reload();
  await a.getByRole('button', { name: 'My posts' }).click();
  await expect(a.getByText('Live', { exact: true })).toBeVisible();
  const mine = a.getByRole('article').filter({ hasText: 'canteen samosas' });
  await mine.getByRole('button', { name: 'Delete', exact: true }).click();
  await mine.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(a.getByText('canteen samosas')).toHaveCount(0);
  await r.reload();
  await expect(r.getByText('canteen samosas')).toHaveCount(0);

  await author.context.close();
  await reader.context.close();
});
