// @ts-check
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { BASE, makeJpeg, onboard } from './flows.js';
import { codeAfter, codeCount } from './stack.js';

/**
 * Phase 33, Stage 8: the college-email journey from the email box to Discover with every new flag
 * off (today's flow) and every new flag on, counting screens, required fields and typed fields;
 * existing accounts across flag changes; a slow network; screenshots of the new screens.
 */
const SHOTS = new URL('../../../docs/phases/assets/phase33/', import.meta.url);
const NEW_FLAGS = [
  'onboarding.simple.v1',
  'nav.simple.v1',
  'chat.starters.v1',
  'likes.target.v1',
  'swipe.undo.v1',
  'launch.waitlist.v1',
];
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };

/** @param {(sql: any) => Promise<any>} fn */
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

/**
 * Sets new flags (all of them, or the given ones). The API caches flags in Redis for 30 s
 * (`platform:flags`); dropping that key makes the next request read them from Postgres, so the
 * test does not wait out the cache.
 * @param {boolean} on @param {readonly string[]} [keys]
 */
async function setNewFlags(on, keys = NEW_FLAGS) {
  await withDb(async (sql) => {
    for (const key of keys) {
      await sql`INSERT INTO platform.feature_flags (key, enabled, rules)
        VALUES (${key}, ${on}, '[]')
        ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    }
  });
  const require = createRequire(new URL('../../api/package.json', import.meta.url));
  const { Redis } = await import(require.resolve('ioredis'));
  const redis = new Redis(/** @type {string} */ (process.env.E2E_REDIS_URL), {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
  });
  try {
    await redis.connect();
    await redis.del('platform:flags');
  } finally {
    redis.disconnect();
  }
}

/** The account and profile status of a test user, by first name. @param {string} name */
const statusOf = (name) =>
  withDb(
    (sql) => sql`SELECT u.status AS account, p.status AS profile
      FROM profiles.profiles p JOIN identity.users u ON u.id = p.user_id
      WHERE p.name = ${name}`,
  ).then((rows) => rows[0]);

/**
 * One visible screen: its main heading and how many fields it shows.
 * @param {import('@playwright/test').Page} page
 */
async function describeScreen(page) {
  const headings = await page.locator('main h1, main h2').allTextContents();
  const heading = headings.map((h) => h.trim()).find(Boolean) ?? '';
  const typed = await page
    .locator(
      'main input[type=text]:visible, main input[type=email]:visible, main input:not([type]):visible, main input[type=date]:visible, main input[type=number]:visible, main textarea:visible, input[type=text]:visible, input[type=email]:visible, input[type=date]:visible, input[type=number]:visible, textarea:visible',
    )
    .evaluateAll((els) => new Set(els).size);
  const required = await page
    .locator('[required]:visible, [aria-required=true]:visible')
    .evaluateAll((els) => new Set(els).size);
  return { heading: (heading ?? '').trim(), typed, required };
}

/**
 * Drives the journey from the email box to Discover, acting on whichever screen is shown, and
 * records every screen.
 * @param {import('@playwright/test').Page} page @param {string} name @param {string} shotPrefix
 */
async function journey(page, name, shotPrefix) {
  /** @type {{ heading: string, typed: number, required: number }[]} */
  const screens = [];
  const record = async (/** @type {string} */ shot) => {
    const screen = await describeScreen(page);
    screens.push(screen);
    if (shot) await page.screenshot({ path: new URL(`${shotPrefix}-${shot}.png`, SHOTS).pathname });
    return screen;
  };
  const email = `e2e-s8-${name.toLowerCase()}-${Date.now()}@northfield.example.edu`;
  await page.goto('/sign-in');
  await expect(page.getByRole('textbox', { name: 'College email' })).toBeVisible();
  await record('01-email');
  await page.getByRole('textbox', { name: 'College email' }).fill(email);
  const before = await codeCount();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => codeAfter(before), { timeout: 10_000 }).not.toBeNull();
  await expect(page.getByRole('textbox', { name: 'Six-digit code' })).toBeVisible();
  await record('02-code');
  await page
    .getByRole('textbox', { name: 'Six-digit code' })
    .fill(/** @type {string} */ (await codeAfter(before)));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Date of birth')).toBeVisible();
  await record('03-details');
  await page.getByLabel('Date of birth').fill('1990-04-12');
  await page.getByLabel(/I agree to the privacy notice/).check();
  await page.getByRole('button', { name: 'Create my account' }).click();
  // On a slow network the account takes a few seconds to create: read the next screen only once
  // the app has left sign-in.
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 60_000 });

  for (let step = 4, loading = 0; step < 30; step += 1) {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(400);
    if (
      /\/$/.test(new URL(page.url()).pathname) &&
      (await page.getByRole('heading', { name: /all set/ }).count()) === 0
    ) {
      const onDiscover = await page.getByRole('navigation').count();
      if (onDiscover > 0 && !(await page.getByRole('button', { name: 'Continue' }).count())) break;
    }
    // On a slow network the next screen can still be loading (no heading yet): wait for it and
    // look again, without counting the half-loaded page as a screen.
    const heading = page.locator('main h1, main h2').filter({ hasText: /\S/ }).first();
    if ((await heading.count()) === 0 && loading < 3) {
      loading += 1;
      step -= 1;
      await heading.waitFor({ timeout: 60_000 }).catch(() => {});
      continue;
    }
    loading = 0;
    const screen = await record(String(step).padStart(2, '0'));
    const h = screen.heading;
    const cont = page.getByRole('button', { name: 'Continue' });
    if (/About you/.test(h)) {
      const first = page.getByRole('textbox', { name: 'First name' });
      if (await first.count()) await first.fill(name);
      const radio = page.getByRole('radio', { name: 'Woman', exact: true });
      if (await radio.count()) await radio.check();
      else await page.getByRole('button', { name: 'Woman', exact: true }).click();
      await cont.click();
    } else if (/Who would you like to meet/.test(h)) {
      const box = page.getByRole('checkbox', { name: 'Man', exact: true });
      const man = page.getByRole('button', { name: 'Man', exact: true }).first();
      await expect(box.or(man).first()).toBeVisible({ timeout: 30_000 });
      if (await box.count()) {
        // The long flow: who to meet only; looking-for has its own screen.
        await box.check();
      } else {
        // The simple flow: who to meet and looking-for on one screen, by taps. The looking-for
        // choices come from the catalog, which may arrive later on a slow network.
        await man.click();
        await expect(man).toHaveAttribute('aria-pressed', 'true');
        const lfButton = page.getByRole('button', { name: 'A long-term relationship' }).first();
        await expect(lfButton).toBeVisible({ timeout: 30_000 });
        await lfButton.click();
        await expect(lfButton).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(cont).toBeEnabled({ timeout: 30_000 });
      await cont.click();
    } else if (/Which ages/.test(h)) {
      await page.getByRole('spinbutton', { name: 'From' }).fill('30');
      await page.getByRole('spinbutton', { name: 'To' }).fill('40');
      await cont.click();
    } else if (/What are you looking for/.test(h)) {
      await page.getByRole('radio', { name: 'A long-term relationship' }).check();
      await cont.click();
    } else if (/Add your photos/.test(h)) {
      await page.getByTestId('photo-input').setInputFiles([
        { name: 'one.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 20) },
        { name: 'two.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 200) },
      ]);
      await expect(cont).toBeEnabled({ timeout: 30_000 });
      await cont.click();
    } else if (/Tell us about you/.test(h)) {
      await page
        .getByRole('textbox', { name: 'About me' })
        .fill(`Hi, I am ${name}. Chai and bad puns.`);
      await cont.click();
    } else if (/What do you enjoy/.test(h)) {
      for (const interest of ['Cricket', 'Coffee', 'Movies']) {
        await page.getByRole('button', { name: interest, exact: true }).click();
      }
      await cont.click();
    } else if (/Show your personality/.test(h)) {
      await page.getByRole('button', { name: 'Add a prompt' }).click();
      await page
        .getByRole('textbox', { name: 'Your answer' })
        .fill('A long walk and a strong chai.');
      await cont.click();
    } else if (/A bit more about you|Relationship style|Dealbreakers/.test(h)) {
      await page.getByRole('button', { name: 'Skip' }).click();
    } else if (/You are in/.test(h)) {
      const choice = page.getByRole('radio', { name: /^Nobody/ });
      await choice.waitFor({ timeout: 8_000 }).catch(() => {});
      if ((await choice.count()) > 0) {
        await choice.click();
        await expect(choice).toBeChecked();
      }
      await page
        .getByRole('button', { name: /Finish|start discovering/i })
        .first()
        .click();
    } else if (/all set/.test(h)) {
      await page.getByRole('button', { name: 'Start discovering' }).click();
    } else {
      throw new Error(`unknown screen: ${JSON.stringify(screen)}`);
    }
    // Wait for the answer to be saved and the next screen to appear (slow networks), so a screen
    // is never answered twice.
    await expect
      .poll(async () => (await describeScreen(page)).heading, { timeout: 60_000 })
      .not.toBe(h);
  }
  await record('99-discover');
  return { email, screens };
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

/** @type {Record<string, unknown>} */
const counts = {};

test.afterAll(async () => {
  await setNewFlags(false).catch(() => {});
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed results path
  await writeFile(new URL('counts.json', SHOTS), `${JSON.stringify(counts, null, 2)}\n`);
});

for (const [label, on] of /** @type {const} */ ([
  ['flags-off', false],
  ['flags-on', true],
])) {
  for (const [size, viewport] of /** @type {const} */ ([
    ['phone', PHONE],
    ['laptop', LAPTOP],
  ])) {
    test(`college email to Discover, all new flags ${on ? 'on' : 'off'}, ${size}`, async ({
      browser,
    }) => {
      test.setTimeout(420_000);
      if (size === 'phone') await setNewFlags(on);
      const context = await browser.newContext({ baseURL: BASE(), viewport, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const { screens } = await journey(
        page,
        `${label}${size}`.replace(/-/g, ''),
        `${label}-${size}`,
      );
      counts[`${label}-${size}`] = {
        screens: screens.length,
        required: screens.reduce((n, s) => n + s.required, 0),
        typed: screens.reduce((n, s) => n + s.typed, 0),
        list: screens,
      };
      await context.close();
    });
  }
}

test('an existing account stays active and reaches Discover as each new flag goes on and off', async ({
  browser,
}) => {
  test.setTimeout(900_000);
  await setNewFlags(false);
  const name = `Existing${Date.now() % 100000}`;
  const { context, page } = await onboard(browser, { name, gender: 'Woman', seeking: 'Man' });
  expect(await statusOf(name)).toEqual({ account: 'active', profile: 'active' });
  /** @type {Record<string, unknown>} */
  const seen = {};
  for (const key of NEW_FLAGS) {
    for (const on of [true, false]) {
      await setNewFlags(on, [key]);
      await page.goto('/');
      await page.waitForLoadState('networkidle').catch(() => {});
      // Never sent back to sign-up or onboarding by a flag change.
      await expect(page).not.toHaveURL(/\/(onboarding|sign-in)/);
      await expect(page.getByRole('navigation').first()).toBeVisible();
      const status = await statusOf(name);
      expect(status).toEqual({ account: 'active', profile: 'active' });
      seen[`${key}:${on ? 'on' : 'off'}`] = status;
    }
  }
  counts['existing-account-flag-toggles'] = seen;
  await context.close();
});

test('the simple journey still reaches Discover on a slow network (1.5 s per API call)', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  await setNewFlags(true);
  const context = await browser.newContext({
    baseURL: BASE(),
    viewport: PHONE,
    deviceScaleFactor: 1,
  });
  await context.route('**/v1/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const page = await context.newPage();
  const { screens } = await journey(page, `Slow${Date.now() % 100000}`, 'slow-network-phone');
  counts['slow-network-phone'] = { screens: screens.length };
  await context.close();
});

test('opening countdown before a college opens, and the waitlist for another college', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  await setNewFlags(false);
  const name = `Opening${Date.now() % 100000}`;
  const { context, page } = await onboard(browser, { name, gender: 'Woman', seeking: 'Man' });
  const collegeId = await withDb(
    (sql) => sql`SELECT college_id AS "collegeId" FROM profiles.profiles WHERE name = ${name}`,
  ).then((rows) => rows[0].collegeId);
  const opensAt = new Date(Date.now() + 3 * 86_400_000 + 5 * 3_600_000);
  await withDb(
    (sql) => sql`INSERT INTO platform.college_openings (college_id, opens_at)
      VALUES (${collegeId}, ${opensAt}) ON CONFLICT (college_id) DO UPDATE SET opens_at = EXCLUDED.opens_at`,
  );
  try {
    // The server caches "is any college waiting" for 30 s.
    await new Promise((resolve) => setTimeout(resolve, 32_000));
    for (const [size, viewport] of /** @type {const} */ ([
      ['phone', PHONE],
      ['laptop', LAPTOP],
    ])) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Finish my profile' })).toBeVisible({
        timeout: 20_000,
      });
      await page.screenshot({ path: new URL(`opening-countdown-${size}.png`, SHOTS).pathname });
    }
    expect(await statusOf(name)).toEqual({ account: 'active', profile: 'active' });
  } finally {
    await withDb(
      (sql) => sql`DELETE FROM platform.college_openings WHERE college_id = ${collegeId}`,
    );
  }
  await context.close();

  // The waitlist, after an email from a college that is not on Vouch yet.
  await setNewFlags(true, ['launch.waitlist.v1']);
  for (const [size, viewport] of /** @type {const} */ ([
    ['phone', PHONE],
    ['laptop', LAPTOP],
  ])) {
    const ctx = await browser.newContext({ baseURL: BASE(), viewport, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.goto('/sign-in');
    await p
      .getByRole('textbox', { name: 'College email' })
      .fill(`someone-${size}@not-on-vouch.example.org`);
    await p.getByRole('button', { name: 'Continue' }).click();
    await expect(
      p.getByRole('button', { name: /waitlist|Keep me posted|Tell me/i }).first(),
    ).toBeVisible({
      timeout: 15_000,
    });
    await p.screenshot({ path: new URL(`waitlist-${size}.png`, SHOTS).pathname, fullPage: true });
    await ctx.close();
  }
});
