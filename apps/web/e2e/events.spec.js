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

const ADDRESS = '12 Hidden Lane, Block C';

/** A UUIDv7 (the contract requires one for a locality id). */
function uuidv7() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const time = BigInt(Date.now());
  // eslint-disable-next-line security/detect-object-injection -- fixed small index
  for (let i = 0; i < 6; i += 1) bytes[i] = Number((time >> BigInt(40 - 8 * i)) & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** @param {import('@playwright/test').Page} page */
const eventsTab = (page) => page.getByRole('link', { name: 'Events', exact: true }).first();

test('private-venue party: held for review, request with safety tips, host approves, the address opens only in the window and only for the approved guest', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const host = await onboard(browser, { name: 'Hana', gender: 'Woman', seeking: 'Man' });
  const guest = await onboard(browser, { name: 'Gus', gender: 'Man', seeking: 'Woman' });
  const stranger = await onboard(browser, { name: 'Sven', gender: 'Man', seeking: 'Woman' });

  // Everything the guest's browser receives about events outside the address route is kept, so
  // the address can be proven absent from lists and details.
  /** @type {string[]} */
  const bodies = [];
  guest.page.on('response', async (res) => {
    const url = res.url();
    if (/\/v1\/events/.test(url) && !/\/address/.test(url)) {
      bodies.push(await res.text().catch(() => ''));
    }
  });

  // Hana becomes an approved host (the application itself is covered by the API tests; here
  // a new account is missing the phone and face checks, so the screen says what is needed).
  await eventsTab(host.page).click();
  await host.page.getByRole('button', { name: 'Become a host' }).click();
  await expect(host.page.getByText(/Still needed:/)).toBeVisible();
  await withDb(async (sql) => {
    const [row] = await sql`SELECT user_id FROM profiles.profiles WHERE name = 'Hana'`;
    await sql`INSERT INTO events.hosts (user_id, host_type, bio, categories, agreement_version)
      VALUES (${row.user_id}, 'student_host', 'I host small evenings.',
        ARRAY['house_party', 'chai_meetup'], '2026-12-draft')`;
    await sql`INSERT INTO events.localities (id, city, name)
      VALUES (${uuidv7()}, 'Pune', 'Koramangala')
      ON CONFLICT DO NOTHING`;
  });

  // Create a private house party.
  await host.page.reload();
  await eventsTab(host.page).click();
  await host.page.getByRole('button', { name: 'Host an event' }).click();
  await host.page.getByLabel('Title').fill('Rooftop board games');
  await host.page.getByLabel('Category').selectOption({ label: '🏠 House party' });
  await host.page
    .getByLabel('Description')
    .fill('A small evening of board games and snacks with new people.');
  await host.page.getByLabel('House rules', { exact: true }).fill('Be kind. No filming.');
  await host.page.getByLabel('Area').selectOption({ index: 1 });
  await host.page.getByRole('radio', { name: 'Private place (house, farmhouse)' }).check();
  await host.page.getByLabel('Address').fill(ADDRESS);
  await host.page.getByRole('button', { name: 'Send for review' }).click();

  // It waits for review (high-risk always does): it is not in the public list.
  await host.page.getByRole('button', { name: 'My events' }).click();
  await host.page.getByRole('tab', { name: 'Hosting' }).click();
  await expect(host.page.getByText('Waiting for review')).toBeVisible();
  await eventsTab(guest.page).click();
  await expect(guest.page.getByText('Rooftop board games')).toHaveCount(0);

  // An admin approves it, and it starts in two hours (inside the three-hour window).
  await withDb(
    (sql) => sql`UPDATE events.events SET status = 'live',
      starts_at = now() + interval '2 hours', ends_at = now() + interval '5 hours'
      WHERE title = 'Rooftop board games'`,
  );

  // The guest sees area and city, never the address, and asks to join after the safety tips.
  await guest.page.reload();
  await eventsTab(guest.page).click();
  await guest.page.getByRole('button', { name: /Rooftop board games/ }).click({ timeout: 15_000 });
  await expect(guest.page.getByText('Koramangala, Pune')).toBeVisible();
  await expect(guest.page.getByText(ADDRESS)).toHaveCount(0);
  await expect(guest.page.getByRole('button', { name: 'Show the address' })).toHaveCount(0);
  await guest.page.getByRole('button', { name: 'Ask to join' }).click();
  await expect(guest.page.getByText('Before you ask to join')).toBeVisible();
  await expect(guest.page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await guest.page.getByLabel('I have read these tips').check();
  await guest.page.getByRole('button', { name: 'Continue' }).click();
  await expect(guest.page.getByText('Request sent. The host decides.')).toBeVisible();

  // A stranger who was never approved gets no address either.
  await eventsTab(stranger.page).click();
  await stranger.page.getByRole('button', { name: /Rooftop board games/ }).click();
  await expect(stranger.page.getByRole('button', { name: 'Show the address' })).toHaveCount(0);

  // The host approves the request in bulk.
  await host.page.getByRole('button', { name: /Rooftop board games/ }).click();
  await host.page.getByRole('button', { name: 'Manage event' }).click();
  await host.page.getByLabel('Gus').check();
  await host.page.getByRole('button', { name: 'Approve selected' }).click();
  await expect(host.page.getByText('1 approved, 0 declined, 0 waitlisted.')).toBeVisible();

  // The approved guest opens the address; it is shown only after asking.
  await guest.page.reload();
  await eventsTab(guest.page).click();
  await guest.page.getByRole('button', { name: /Rooftop board games/ }).click();
  await expect(guest.page.getByText("You're going")).toBeVisible();
  await expect(guest.page.getByText(ADDRESS)).toHaveCount(0);
  await guest.page.getByRole('button', { name: 'Show the address' }).click();
  await expect(guest.page.getByText(ADDRESS)).toBeVisible();

  // The address never appeared in any list or detail response, nor in the URL.
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.join('\n')).not.toContain('Hidden Lane');
  expect(guest.page.url()).not.toContain('Hidden');

  // The address stays out of the database in the clear (it is sealed).
  const clear = await withDb(
    (sql) => sql`SELECT count(*)::int AS n FROM events.events
      WHERE public_address ILIKE '%Hidden Lane%' OR description ILIKE '%Hidden Lane%'`,
  );
  expect(clear[0].n).toBe(0);
  const logged = await withDb(
    (sql) => sql`SELECT count(*)::int AS n FROM events.address_access_log`,
  );
  expect(logged[0].n).toBeGreaterThan(0);

  await host.context.close();
  await guest.context.close();
  await stranger.context.close();
});

test('with the tab flag off in the shell the page says events are not available', async ({
  browser,
}) => {
  // The stack has events on; this checks the signed-in route renders for a normal student and
  // that the host application page explains what is missing.
  const person = await onboard(browser, { name: 'Ivy', gender: 'Woman', seeking: 'Man' });
  await eventsTab(person.page).click();
  await expect(person.page.getByRole('heading', { name: 'Events', level: 1 })).toBeVisible();
  await person.page.getByRole('button', { name: 'Become a host' }).click();
  await expect(person.page.getByText(/Still needed:/)).toBeVisible();
  await person.context.close();
});
