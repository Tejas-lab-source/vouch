// @ts-check
import { expect, test } from '@playwright/test';
import { seriousViolations } from './axe.js';
import { matchedPair, openChat } from './flows.js';

// One retry: the match pop-up of the setup flow can be late on a busy CI runner.
test.describe.configure({ timeout: 300_000, retries: 1 });

/**
 * Invites `them` to a game from `me`'s open chat and has `them` accept.
 * @param {import('@playwright/test').Page} me @param {import('@playwright/test').Page} them @param {string} gameName
 */
async function startGame(me, them, gameName) {
  await me.getByTestId('game-open').click();
  await me.getByRole('radio', { name: gameName }).check();
  await me.getByRole('button', { name: 'Send invite' }).click();
  await them.getByRole('button', { name: 'Let us play' }).click();
  await expect(me.getByTestId('game-bar')).toBeVisible();
  await expect(them.getByTestId('game-bar')).toBeVisible();
}

test('Would You Rather and the Compatibility Quiz, start to finish; Skip and End are always there', async ({
  browser,
}) => {
  // A retry must not meet the first attempt's students in the deck (same names → no match).
  const [her, him] = [
    ['Leela', 'Dev'],
    ['Tara', 'Neel'],
  ][Math.min(test.info().retry, 1)] ?? ['Leela', 'Dev'];
  const { a: leela, b: dev } = await matchedPair(browser, { woman: her, man: him });
  await openChat(leela.page, him);
  await openChat(dev.page, her);

  // The game button is on both sides; the picker offers Chill, General and English by default
  // (Flirty and Campus only appear when the server allows them).
  await leela.page.getByTestId('game-open').click();
  await expect(leela.page.getByRole('radio', { name: /^Would You Rather/ })).toBeVisible();
  await expect(leela.page.getByRole('radio', { name: 'Flirty' })).toHaveCount(0);
  await leela.page.getByRole('button', { name: 'Close dialog' }).click();

  // Would You Rather: both pick the first option; the reveal shows both together.
  await startGame(leela.page, dev.page, 'Would You Rather');
  for (const who of [leela, dev]) {
    await expect(who.page.getByRole('button', { name: 'Skip' })).toBeVisible();
    await expect(who.page.getByRole('button', { name: 'End game' })).toBeVisible();
    await expect(who.page.getByText('Waiting for them')).toHaveCount(0);
  }
  expect(await seriousViolations(leela.page)).toEqual([]);
  const options = leela.page.getByTestId('game-bar').locator('.w-game__choices button');
  await options.first().click();
  // Before Arjun answers, Arjun's chat shows nothing of Mira's pick.
  await expect(dev.page.getByText('You both picked the same')).toHaveCount(0);
  await dev.page.getByTestId('game-bar').locator('.w-game__choices button').first().click();
  for (const who of [leela, dev]) {
    await expect(who.page.getByText('You both picked the same').first()).toBeVisible({
      timeout: 15_000,
    });
  }
  // End it (no score, no penalty).
  await leela.page.getByRole('button', { name: 'End game' }).click();
  await expect(dev.page.getByText('The game ended. No score to worry about.').first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(leela.page.getByTestId('game-bar')).toHaveCount(0);

  // Compatibility Quiz: ten private questions each; the result appears only when both finish.
  await startGame(dev.page, leela.page, 'Compatibility Quiz');
  for (let i = 0; i < 10; i += 1) {
    const choices = leela.page.getByTestId('game-bar').locator('.w-game__choices button');
    await choices.first().click();
    if (i < 9) await expect(choices.first()).toBeEnabled();
  }
  await expect(leela.page.getByText(/You matched on/)).toHaveCount(0);
  await expect(dev.page.getByText(/You matched on/)).toHaveCount(0);
  for (let i = 0; i < 10; i += 1) {
    await dev.page.getByTestId('game-bar').locator('.w-game__choices button').first().click();
  }
  for (const who of [leela, dev]) {
    await expect(who.page.getByText('You matched on 10 of 10').first()).toBeVisible({
      timeout: 20_000,
    });
  }
});

test('Truth or Dare: skip a dare, end the game, and report a game card', async ({ browser }) => {
  const [her, him] = [
    ['Sana', 'Kabir'],
    ['Ira', 'Rohan'],
  ][Math.min(test.info().retry, 1)] ?? ['Sana', 'Kabir'];
  const { a: sana, b: kabir } = await matchedPair(browser, { woman: her, man: him });
  await openChat(sana.page, him);
  await openChat(kabir.page, her);
  await startGame(sana.page, kabir.page, 'Truth or Dare');

  // The inviter picks first. Choose Dare: the prompt appears with the in-chat rules in view.
  await expect(sana.page.getByRole('button', { name: 'Dare' })).toBeVisible();
  await expect(sana.page.getByText(/no photos, no meeting/)).toBeVisible();
  await sana.page.getByRole('button', { name: 'Dare' }).click();
  // Whoever is up to respond can Skip with no penalty: no "lost", no streak.
  await expect(async () => {
    const n =
      (await sana.page.getByRole('button', { name: 'Send answer' }).count()) +
      (await kabir.page.getByRole('button', { name: 'Send answer' }).count());
    expect(n).toBe(1);
  }).toPass();
  const responder = (await kabir.page.getByRole('button', { name: 'Send answer' }).count())
    ? kabir
    : sana;
  await responder.page.getByRole('button', { name: 'Skip' }).click();
  await expect(sana.page.getByText('Skipped').first()).toBeVisible({ timeout: 15_000 });
  const text = await sana.page.evaluate(() => globalThis.document.body.innerText);
  expect(text).not.toMatch(/\b(you lost|you lose|loser|streak|penalty)\b/i);

  // Report any game card: opens the chat's report dialog with the card among the evidence.
  await sana.page.getByRole('button', { name: 'Report this card' }).first().click();
  const dialog = sana.page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio').first().check();
  await dialog.getByRole('button', { name: /^Send report|^Report$|^Submit/ }).click();
  await expect(dialog.getByRole('status')).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  // End the game: both are told neutrally.
  await sana.page.getByRole('button', { name: 'End game' }).click();
  await expect(
    kabir.page.getByText('The game ended. No score to worry about.').first(),
  ).toBeVisible({ timeout: 15_000 });
});
