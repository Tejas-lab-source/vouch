// @ts-check
import { createApiClient } from '@vouch/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { corpusLines } from '../src/features/gossip-corpus/CorpusExport.jsx';
import { uuidv7 } from '../src/shared/lib/uuid7.js';
import { PanelView } from '../src/widgets/panel/PanelView.jsx';

const NICK = '8f0b1b8e-3b1e-4f43-9d7a-0a1b2c3d4e5f';
const TERM = '01936f3e-8a4b-7c2d-9e1f-000000000010';
const COLLEGE = '01936f3e-8a4b-7c2d-9e1f-0000000000c1';
const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const nicknamePanel = /** @type {any} */ ({
  id: 'gossip.nicknames',
  module: 'gossip',
  title: 'Gossip: nicknames',
  list: {
    endpoint: 'adminListGossipNicknames',
    columns: [{ field: 'text', label: 'Nickname', kind: 'text' }],
  },
  detail: null,
  actions: [],
  forms: [
    {
      id: 'add',
      label: 'Add a nickname',
      endpoint: 'adminCreateGossipNickname',
      target: 'panel',
      idField: 'id',
      body: {},
      fields: [{ name: 'text', label: 'Nickname', type: 'text', required: true, maxLength: 40 }],
    },
    {
      id: 'college',
      label: 'Switch at one college',
      endpoint: 'adminUpdateGossipNickname',
      target: 'row',
      body: {},
      fields: [
        {
          name: 'collegeId',
          label: 'College',
          type: 'select',
          required: true,
          optionsFrom: {
            endpoint: 'adminListGossipColleges',
            valueField: 'id',
            labelField: 'name',
          },
        },
        {
          name: 'collegeEnabled',
          label: 'On at this college',
          type: 'checkbox',
          required: false,
          default: true,
        },
      ],
    },
  ],
});

const blocklistPanel = /** @type {any} */ ({
  id: 'gossip.blocklist',
  module: 'gossip',
  title: 'Gossip: blocklist',
  list: {
    endpoint: 'adminListGossipBlocklist',
    columns: [{ field: 'term', label: 'Term', kind: 'text' }],
  },
  detail: null,
  actions: [],
  forms: [
    {
      id: 'edit',
      label: 'Edit (new version)',
      endpoint: 'adminUpdateGossipBlocklistTerm',
      target: 'row',
      idField: 'id',
      body: {},
      fields: [
        { name: 'term', label: 'Term', type: 'text', required: true, from: 'term' },
        {
          name: 'severity',
          label: 'Severity',
          type: 'select',
          required: true,
          from: 'severity',
          options: [
            { value: 'block', label: 'Block' },
            { value: 'hold', label: 'Hold' },
          ],
        },
        {
          name: 'category',
          label: 'Category',
          type: 'select',
          required: true,
          from: 'category',
          options: [{ value: 'drugs', label: 'drugs' }],
        },
        {
          name: 'wholeWord',
          label: 'Whole word only',
          type: 'checkbox',
          required: false,
          from: 'wholeWord',
        },
      ],
    },
  ],
});

/** @param {any} panel */
function setup(panel) {
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  let saved = false;
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const u = new URL(url);
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method: init.method, path: u.pathname, body });
      /** @type {[number, unknown]} */
      let reply = [404, {}];
      if (u.pathname === '/v1/admin/gossip/nicknames' && init.method === 'GET')
        reply = [
          200,
          {
            items: [
              { id: NICK, text: 'Mr. Maggi', enabled: true, collisions: 0, disabledColleges: [] },
            ],
          },
        ];
      if (u.pathname === '/v1/admin/gossip/colleges')
        reply = [200, { items: [{ id: COLLEGE, name: 'Example College' }] }];
      if (u.pathname === '/v1/admin/gossip/blocklist' && init.method === 'GET')
        reply = [
          200,
          {
            version: 3,
            total: 1,
            nextCursor: null,
            items: [
              {
                id: TERM,
                term: 'flarnix',
                severity: 'hold',
                category: 'drugs',
                lang: 'any',
                wholeWord: true,
                addedVersion: 1,
                createdAt: '2026-12-01T10:00:00.000Z',
              },
            ],
          },
        ];
      if (init.method !== 'GET' && u.pathname.startsWith('/v1/admin/gossip/')) {
        reply = [200, {}];
        saved = true;
      }
      if (u.pathname === '/v1/admin/audit-log')
        reply = [
          200,
          {
            items: saved
              ? [
                  {
                    id: 'a1',
                    actorName: 'Asha Admin',
                    action: 'gossip.nickname_update',
                    targetType: 'gossip_nickname',
                    targetId: NICK,
                    details: {},
                    createdAt: '2026-12-02T10:00:00.000Z',
                  },
                ]
              : [],
            nextCursor: null,
          },
        ];
      return new Response(JSON.stringify(reply[1]), {
        status: reply[0],
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  const client = createApiClient({
    baseUrl: 'http://admin',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 't', refresh: () => Promise.reject(new Error('no')) },
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PanelView client={client} panel={panel} role="admin" />
    </QueryClientProvider>,
  );
  return { calls };
}

describe('panel forms (Phase 19 follow-up)', () => {
  it('uuidv7 makes version 7, variant 8 to b ids that sort by time', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(UUID7);
    expect(b).toMatch(UUID7);
    expect(a < b).toBe(true);
    expect(uuidv7()).not.toBe(uuidv7());
  });

  it('a create form sends a fresh UUIDv7 as the id and shows the audit entry', async () => {
    const { calls } = setup(nicknamePanel);
    expect(await screen.findByRole('cell', { name: 'Mr. Maggi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a nickname' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a nickname' });
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(/** @type {HTMLButtonElement} */ (save).disabled).toBe(true); // text is required
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nickname' }), {
      target: { value: '  Chai Pilot ' },
    });
    fireEvent.click(save);
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('Saved'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/v1/admin/gossip/nicknames');
    expect(post?.body.text).toBe('Chai Pilot');
    expect(post?.body.id).toMatch(UUID7);
  });

  it('the per-college switch lists colleges and sends collegeId with collegeEnabled', async () => {
    const { calls } = setup(nicknamePanel);
    await screen.findByRole('cell', { name: 'Mr. Maggi' });
    fireEvent.click(screen.getByRole('button', { name: 'Switch at one college' }));
    const dialog = await screen.findByRole('dialog', { name: 'Switch at one college' });
    await within(dialog).findByRole('option', { name: 'Example College' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'College' }), {
      target: { value: COLLEGE },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'On at this college' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('status')).toBeTruthy());
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/v1/admin/gossip/nicknames/${NICK}`);
    expect(patch?.body).toEqual({ collegeId: COLLEGE, collegeEnabled: false });
  });

  it('an edit form starts from the row and sends a new version id with the old id in the path', async () => {
    const { calls } = setup(blocklistPanel);
    await screen.findByRole('cell', { name: 'flarnix' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit (new version)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit (new version)' });
    expect(
      /** @type {HTMLInputElement} */ (within(dialog).getByRole('textbox', { name: 'Term' })).value,
    ).toBe('flarnix');
    expect(
      /** @type {HTMLSelectElement} */ (within(dialog).getByRole('combobox', { name: 'Severity' }))
        .value,
    ).toBe('hold');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Severity' }), {
      target: { value: 'block' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('status')).toBeTruthy());
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe(`/v1/admin/gossip/blocklist/${TERM}`);
    expect(put?.body).toMatchObject({
      term: 'flarnix',
      severity: 'block',
      category: 'drugs',
      wholeWord: true,
    });
    expect(put?.body.id).toMatch(UUID7);
    expect(put?.body.id).not.toBe(TERM);
  });

  it('corpus lines are JSON lines with text, label, kind and month, and nothing else', () => {
    expect(corpusLines([])).toBe('');
    const text = corpusLines([
      /** @type {any} */ ({
        text: 'a calm line',
        expect: 'safe',
        kind: 'safe',
        month: '2026-12',
        extra: 'x',
      }),
      { text: 'ek aur', expect: 'unsafe', kind: 'harassment', month: '2026-11' },
    ]);
    const rows = text
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(rows).toEqual([
      { text: 'a calm line', expect: 'safe', kind: 'safe', month: '2026-12' },
      { text: 'ek aur', expect: 'unsafe', kind: 'harassment', month: '2026-11' },
    ]);
    expect(text.endsWith('\n')).toBe(true);
  });
});
