// @ts-check
import { expect, test } from '@playwright/test';
import { onboard, SHOTS, waitForCard } from './flows.js';

test('a new student gets a first deck, sees why a person was chosen, and can switch personalising off and reset it', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const asha = await onboard(browser, { name: 'Asha', gender: 'Woman', seeking: 'Man' });
  await onboard(browser, { name: 'Kabir', gender: 'Man', seeking: 'Woman' });

  // The first deck is ready and the card says why (both picked Cricket, Coffee and Movies).
  const card = await waitForCard(asha.page, 'Kabir');
  await card.getByRole('button', { name: 'Why this person?' }).click();
  const reasons = card.getByRole('list', { name: 'Why you are seeing this profile' });
  await expect(reasons).toBeVisible();
  await expect(reasons).toContainText('You both like');
  // No score, ranking number or "liked you" wording anywhere on the card.
  await expect(card).not.toContainText(/score|rank|liked you/i);
  await asha.page.screenshot({ path: new URL('phase17-web-why.png', SHOTS).pathname });

  // Settings → Privacy: "Personalise my deck" is on by default, can be switched off (and stays
  // off after a reload), and the reset asks once.
  await asha.page.goto('/settings');
  const toggle = asha.page.getByRole('checkbox', { name: 'Personalise my deck' });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await asha.page.reload();
  await expect(asha.page.getByRole('checkbox', { name: 'Personalise my deck' })).not.toBeChecked();
  await asha.page.screenshot({ path: new URL('phase17-web-personalise.png', SHOTS).pathname });
  await asha.page.getByRole('button', { name: 'Reset my recommendations' }).click();
  await asha.page.getByRole('button', { name: 'Yes, forget it' }).click();
  await expect(asha.page.getByRole('button', { name: 'Reset my recommendations' })).toBeVisible();
  // The deck still works with personalising off.
  await asha.page.goto('/');
  await waitForCard(asha.page, 'Kabir');
});
