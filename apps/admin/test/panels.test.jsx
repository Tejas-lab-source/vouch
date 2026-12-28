// @ts-check
import { createApiClient } from '@vouch/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getPath, pathParams, rowId } from '../src/shared/lib/panels.js';
import { PanelView } from '../src/widgets/panel/PanelView.jsx';

const REPORT = '01936f3e-8a4b-7c2d-9e1f-000000000001';
const REVIEW = '01936f3e-8a4b-7c2d-9e1f-000000000002';
const OTHER = '01936f3e-8a4b-7c2d-9e1f-000000000003';
const panel = /** @type {any} */ ({
  id: 'safety.reports',
  module: 'safety',
  title: 'Reports',
  list: {
    endpoint: 'adminListReports',
    columns: [
      { field: 'reason', label: 'Reason', kind: 'text' },
      { field: 'targetId', label: 'Reported user', kind: 'user' },
    ],
  },
  detail: {
    endpoint: 'adminGetReport',
    fields: [{ field: 'evidence.note', label: 'Note', kind: 'text' }],
  },
  actions: [
    {
      id: 'ban',
      label: 'Ban user',
      endpoint: 'adminActOnReport',
      body: { action: 'ban' },
      needsNote: true,
      confirm: true,
      danger: true,
    },
  ],
});

/** @param {any} [def] */
/** Phase 30: extra review rows for one test (a face account's student ID). @type {any[]} */
let extraReviews = [];
const FACE_REVIEW = '01936f3e-8a4b-7c2d-9e1f-000000000009';
const NORTHFIELD = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70';

function setup(def = panel) {
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  let acted = false;
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const u = new URL(url);
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method: init.method, path: `${u.pathname}${u.search}`, body });
      /** @type {[number, unknown]} */
      let reply = [404, {}];
      if (u.pathname === '/v1/admin/reports')
        reply = [
          200,
          {
            items: [
              {
                reportId: REPORT,
                reason: 'harassment',
                targetId: 'u_target_0000000000000',
                status: 'open',
              },
            ],
            nextCursor: null,
          },
        ];
      if (u.pathname === '/v1/admin/verification-reviews')
        reply = [
          200,
          {
            items: [
              {
                reviewId: REVIEW,
                userId: 'u_twin00000000000000000',
                status: 'pending',
                idImageUrl: null,
                submittedAt: '2026-11-30T10:00:00.000Z',
                decidedAt: null,
                possibleBanEvasion: true,
              },
              {
                reviewId: OTHER,
                userId: 'u_plain0000000000000000',
                status: 'pending',
                idImageUrl: null,
                submittedAt: '2026-11-30T10:00:00.000Z',
                decidedAt: null,
                possibleBanEvasion: false,
              },
              ...extraReviews,
            ],
            nextCursor: null,
          },
        ];
      if (u.pathname === '/v1/admin/verification-colleges')
        reply = [200, { items: [{ id: NORTHFIELD, name: 'Northfield Institute' }] }];
      if (u.pathname.startsWith('/v1/admin/verification-reviews/') && init.method === 'POST') {
        reply = [200, {}];
        acted = true;
      }
      if (u.pathname === `/v1/admin/reports/${REPORT}`)
        reply = [200, { evidence: { note: 'rude' } }];
      if (u.pathname === `/v1/admin/reports/${REPORT}/actions`) {
        reply = [200, {}];
        acted = true;
      }
      // The entry is stored from the outbox after the action (ADR 0025): none before it.
      if (u.pathname === '/v1/admin/audit-log')
        reply = [
          200,
          {
            items: !acted
              ? []
              : [
                  {
                    id: 'a1',
                    actorName: 'Asha Admin',
                    action: 'report.ban',
                    targetType: 'report',
                    targetId: REPORT,
                    details: {},
                    createdAt: '2026-11-22T10:00:00.000Z',
                  },
                ],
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
      <PanelView client={client} panel={def} />
    </QueryClientProvider>,
  );
  return { calls };
}

describe('generic admin panels', () => {
  it('helpers: dotted paths, the row id convention and path parameters', () => {
    expect(getPath({ evidence: { note: 'x' } }, 'evidence.note')).toBe('x');
    expect(getPath({ a: null }, 'a.b')).toBeUndefined();
    expect(rowId({ reportId: 'r', targetId: 't' })).toBe('r');
    expect(rowId({ banId: 'b', userId: 'u' })).toBe('b');
    expect(pathParams('/v1/admin/reports/{id}/actions')).toEqual(['id']);
  });

  it('renders the list from the definition, opens the detail, and an action asks for a note, confirms, then shows its audit entry', async () => {
    const { calls } = setup();
    expect(await screen.findByRole('columnheader', { name: 'Reason' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'harassment' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('rude')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ban user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ban user?' });
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    expect(/** @type {HTMLButtonElement} */ (confirm).disabled).toBe(true); // a note is required
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note for the audit log' }), {
      target: { value: 'repeated harassment' },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(within(dialog).getByRole('status').textContent).toContain('report.ban on report'),
    );
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: `/v1/admin/reports/${REPORT}/actions`,
      body: { action: 'ban', note: 'repeated harassment' },
    });
  });

  it('passes the fixed list query of a panel (Phase 15A: priority cases)', async () => {
    const { calls } = setup({
      ...panel,
      id: 'safety.priority-cases',
      list: { ...panel.list, query: { priority: 'any_priority' } },
    });
    expect(await screen.findByRole('cell', { name: 'harassment' })).toBeTruthy();
    expect(calls.find((c) => c.path.startsWith('/v1/admin/reports'))?.path).toBe(
      '/v1/admin/reports?priority=any_priority',
    );
  });

  it('Phase 15A: a possible ban evasion is named at the top; its override needs a tick and a reason', async () => {
    const { calls } = setup({
      id: 'safety.verification-reviews',
      module: 'safety',
      title: 'ID verification',
      list: {
        endpoint: 'adminListVerificationReviews',
        columns: [{ field: 'userId', label: 'User', kind: 'user' }],
        alert: { field: 'possibleBanEvasion', label: 'Possible ban evasion' },
      },
      detail: null,
      actions: [
        {
          id: 'approve',
          label: 'Approve',
          endpoint: 'adminDecideVerification',
          body: { decision: 'approve' },
          needsNote: false,
          confirm: true,
          danger: false,
          showWhen: { field: 'possibleBanEvasion', equals: false },
        },
        {
          id: 'approve_override',
          label: 'Approve anyway',
          endpoint: 'adminDecideVerification',
          body: { decision: 'approve', overrideBanEvasion: true },
          needsNote: true,
          noteField: 'reason',
          confirm: true,
          danger: true,
          showWhen: { field: 'possibleBanEvasion', equals: true },
          acknowledge: 'I checked: this is not the banned person.',
        },
      ],
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Possible ban evasion');
    expect(alert.textContent).toContain('u_twin00000000000000000');
    expect(alert.textContent).not.toContain('u_plain0000000000000000');
    // The plain approve is only on the other row; the override only on the flagged one.
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Approve anyway' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve anyway?' });
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note for the audit log' }), {
      target: { value: 'Twin sister; ID and college differ.' },
    });
    expect(/** @type {HTMLButtonElement} */ (confirm).disabled).toBe(true); // not ticked yet
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I checked: this is not the banned person.' }),
    );
    expect(/** @type {HTMLButtonElement} */ (confirm).disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')).toMatchObject({
        path: `/v1/admin/verification-reviews/${REVIEW}/decision`,
        body: {
          decision: 'approve',
          overrideBanEvasion: true,
          reason: 'Twin sister; ID and college differ.',
        },
      }),
    );
  });

  it("Phase 30: a face account's student ID is approved only with the college the ID shows", async () => {
    extraReviews = [
      {
        reviewId: FACE_REVIEW,
        userId: 'u_face00000000000000000',
        status: 'pending',
        idImageUrl: null,
        submittedAt: '2026-11-30T10:00:00.000Z',
        decidedAt: null,
        possibleBanEvasion: false,
        path: 'face_upgrade',
        claimedCollegeName: 'Northfield Institute',
        confirmCollege: true,
      },
    ];
    const collegeField = {
      name: 'confirmedCollegeId',
      label: 'College shown on the student ID',
      type: 'select',
      required: true,
      optionsFrom: {
        endpoint: 'adminListVerificationColleges',
        valueField: 'id',
        labelField: 'name',
      },
    };
    try {
      const { calls } = setup({
        id: 'safety.verification-reviews',
        module: 'safety',
        title: 'ID verification',
        list: {
          endpoint: 'adminListVerificationReviews',
          columns: [
            { field: 'userId', label: 'User', kind: 'user' },
            { field: 'claimedCollegeName', label: 'Claimed college', kind: 'text' },
          ],
        },
        detail: null,
        forms: [
          {
            id: 'approve_student',
            label: 'Approve student ID (confirm college)',
            endpoint: 'adminDecideVerification',
            target: 'row',
            body: { decision: 'approve' },
            showWhen: { field: 'confirmCollege', equals: true },
            hideWhen: { field: 'possibleBanEvasion', equals: true },
            fields: [collegeField],
          },
          {
            id: 'approve_student_override',
            label: 'Approve student ID despite possible ban evasion',
            endpoint: 'adminDecideVerification',
            target: 'row',
            body: { decision: 'approve', overrideBanEvasion: true },
            showWhen: { field: 'possibleBanEvasion', equals: true },
            hideWhen: { field: 'confirmCollege', equals: false },
            fields: [collegeField, { name: 'reason', label: 'Why', type: 'text', required: true }],
          },
        ],
        actions: [
          {
            id: 'approve',
            label: 'Approve',
            endpoint: 'adminDecideVerification',
            body: { decision: 'approve' },
            needsNote: false,
            confirm: true,
            danger: false,
            showWhen: { field: 'possibleBanEvasion', equals: false },
            hideWhen: { field: 'confirmCollege', equals: true },
          },
        ],
      });
      expect(await screen.findByRole('cell', { name: 'Northfield Institute' })).toBeTruthy();
      // Plain approve only on the ordinary row; the college form only on the face row; the
      // override form on no row (the flagged row is not a face upgrade).
      expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
      expect(
        screen.getAllByRole('button', { name: 'Approve student ID (confirm college)' }),
      ).toHaveLength(1);
      expect(
        screen.queryByRole('button', { name: 'Approve student ID despite possible ban evasion' }),
      ).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Approve student ID (confirm college)' }));
      const dialog = await screen.findByRole('dialog');
      const select = /** @type {HTMLSelectElement} */ (
        await within(dialog).findByRole('combobox', { name: 'College shown on the student ID' })
      );
      await within(dialog).findByRole('option', { name: 'Northfield Institute' });
      fireEvent.change(select, { target: { value: NORTHFIELD } });
      fireEvent.click(within(dialog).getByRole('button', { name: /save|confirm|approve/i }));
      await waitFor(() =>
        expect(calls.find((c) => c.method === 'POST')).toMatchObject({
          path: `/v1/admin/verification-reviews/${FACE_REVIEW}/decision`,
          body: { decision: 'approve', confirmedCollegeId: NORTHFIELD },
        }),
      );
    } finally {
      extraReviews = [];
    }
  });
});
