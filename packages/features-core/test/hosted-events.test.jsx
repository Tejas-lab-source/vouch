// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  blankEventForm,
  codeKey,
  costText,
  eventErrorKind,
  eventFormProblem,
  eventStatusKey,
  joinAction,
  newEventId,
  sharePlanText,
  trustedContactProblem,
  useEventAddress,
  useEventUpload,
  useRequestJoin,
  useUpdateEventSettings,
} from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const ID = '01936f3e-8a4b-7c2d-9e1f-000000000301';

describe('hosted events client rules (Phase 23)', () => {
  it('makes v7 ids, so a retried create is the same event', () => {
    expect(newEventId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('checks a form like the contract does', () => {
    const form = blankEventForm({ localityId: ID, category: 'study_group' });
    expect(eventFormProblem(form)).toBe('events.form.errTitle');
    const ok = { ...form, title: 'T', description: 'D', rules: 'R', address: 'A' };
    expect(eventFormProblem(ok)).toBeNull();
    expect(eventFormProblem({ ...ok, alcohol: true })).toBe('events.form.errMinAge');
    expect(eventFormProblem({ ...ok, cost: { kind: 'upfront', amountInr: null } })).toBe(
      'events.form.errCost',
    );
    expect(eventFormProblem({ ...ok, endsAt: ok.startsAt })).toBe('events.form.errEnds');
  });

  it('chooses the right join button', () => {
    expect(joinAction({ mine: true, join: null, full: false })).toBe('manage');
    expect(joinAction({ mine: false, join: null, full: false })).toBe('request');
    expect(joinAction({ mine: false, join: null, full: true })).toBe('waitlist');
    expect(joinAction({ mine: false, join: 'approved', full: true })).toBe('going');
    expect(joinAction({ mine: false, join: 'requested', full: false })).toBe('requested');
  });

  it('describes cost and status, and keeps the address out of the share text', () => {
    expect(costText({ kind: 'upfront', amountInr: 500 })).toEqual([
      'events.card.upfront',
      { amount: 500 },
    ]);
    expect(costText({ kind: 'free', amountInr: null })[0]).toBe('events.card.free');
    expect(eventStatusKey('pending_approval')).toBe('events.card.statusPending');
    expect(eventStatusKey('live')).toBeNull();
    expect(codeKey('verified_organiser')).toBe('verifiedOrganiser');
    const text = sharePlanText(
      { title: 'Movie', area: 'Koramangala', city: 'Bengaluru', startsAt: '2027-01-01T10:00:00Z' },
      (_key, v) => JSON.stringify(v),
    );
    expect(text).toContain('Koramangala');
    expect(text).not.toMatch(/address/i);
  });

  it('classifies errors', () => {
    expect(eventErrorKind({ code: 'ADDRESS_NOT_AVAILABLE' })).toBe('notAvailable');
    expect(eventErrorKind({ code: 'EVENT_TEXT_REJECTED' })).toBe('rejected');
    expect(eventErrorKind({ code: 'FEATURE_DISABLED' })).toBe('disabled');
    expect(eventErrorKind(new TypeError('x'))).toBe('offline');
  });

  it('fetches the private address only when asked, and does not keep it afterwards', async () => {
    const api = fakeApi({
      [`GET /v1/events/:id/address`]: () => [
        200,
        { address: '12 Hidden Lane', availableUntil: '2027-01-01T20:00:00Z' },
      ],
    });
    const { Wrapper, queryClient } = wrapper(api);
    const idle = renderHook(() => useEventAddress(ID, { enabled: false }), { wrapper: Wrapper });
    expect(api.count('GET /v1/events/:id/address')).toBe(0);
    idle.unmount();
    const { result, unmount } = renderHook(() => useEventAddress(ID), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.address).toBe('12 Hidden Lane'));
    unmount();
    await waitFor(() =>
      expect(
        queryClient.getQueryCache().findAll({ queryKey: ['vouch', 'hosted-events', 'address'] }),
      ).toHaveLength(0),
    );
  });

  it('sends the safety-tips acknowledgement with a join request', async () => {
    const api = fakeApi({
      [`POST /v1/events/:id/join`]: () => [200, { join: 'requested' }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => useRequestJoin(), { wrapper: Wrapper });
    await act(async () => {
      result.current.mutate({ eventId: ID, acceptedSafetyTips: true, hideMe: true });
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.calls[0]?.body).toEqual({ acceptedSafetyTips: true, hideMe: true });
  });

  it('checks a trusted contact before saving', () => {
    expect(trustedContactProblem({ name: ' ', contact: 'a@b.in' })).toBe(
      'events.settings.trusted.needName',
    );
    expect(trustedContactProblem({ name: 'Asha', contact: '' })).toBe(
      'events.settings.trusted.needContact',
    );
    expect(trustedContactProblem({ name: 'Asha', contact: 'call me' })).toBe(
      'events.settings.trusted.badContact',
    );
    expect(trustedContactProblem({ name: 'Asha', contact: '+91 98765 43210' })).toBeNull();
    expect(trustedContactProblem({ name: 'Asha', contact: 'asha@example.com' })).toBeNull();
    expect(trustedContactProblem({ name: 'x'.repeat(81), contact: 'a@b.in' })).toBe(
      'events.settings.trusted.needName',
    );
  });

  it('changes one setting and carries the other over unchanged', async () => {
    const contact = { name: 'Asha', contact: 'asha@example.com' };
    const api = fakeApi({
      [`PUT /v1/me/event-settings`]: (body) => [200, body],
    });
    const { Wrapper, queryClient } = wrapper(api);
    queryClient.setQueryData(['vouch', 'hosted-events', 'settings'], {
      hideFromFeed: true,
      trustedContact: null,
    });
    const { result } = renderHook(() => useUpdateEventSettings(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.mutateAsync({ trustedContact: contact });
    });
    expect(api.calls[0]?.body).toEqual({ hideFromFeed: true, trustedContact: contact });
    await act(async () => {
      await result.current.mutateAsync({ hideFromFeed: false });
    });
    expect(api.calls[1]?.body).toEqual({ hideFromFeed: false, trustedContact: contact });
    await act(async () => {
      await result.current.mutateAsync({ trustedContact: null });
    });
    expect(api.calls[2]?.body).toEqual({ hideFromFeed: false, trustedContact: null });
  });

  it('uploads a cover through the media pipeline: create, send to the API, confirm', async () => {
    const upload = '01936f3e-8a4b-7c2d-9e1f-000000000399';
    const api = fakeApi({
      'POST /v1/events/uploads': (body) => [
        201,
        {
          uploadId: upload,
          url: 'http://s3/u',
          method: 'PUT',
          headers: { 'content-type': body.file.contentType },
          expiresAt: '2026-12-31T10:00:00Z',
        },
      ],
      'PUT /v1/media/uploads/:id/content': () => [200, { uploadId: upload, stored: true }],
      'POST /v1/media/uploads/:id/confirm': () => [202, { uploadId: upload, status: 'processing' }],
    });
    const io = {
      prepare: vi.fn(async () => ({
        body: new Blob(['b'], { type: 'image/jpeg' }),
        contentType: /** @type {const} */ ('image/jpeg'),
        sizeBytes: 3,
      })),
    };
    const { Wrapper } = wrapper(api, { photoIo: io });
    const { result } = renderHook(() => useEventUpload(), { wrapper: Wrapper });
    let id;
    await act(async () => {
      id = await result.current.mutateAsync({ purpose: 'event_cover', file: {} });
    });
    expect(id).toBe(upload);
    expect(api.calls[0]?.body).toEqual({
      purpose: 'event_cover',
      file: { contentType: 'image/jpeg', sizeBytes: 3 },
    });
    expect(api.count('PUT /v1/media/uploads/:id/content')).toBe(1); // ADR 0146: through the API
    expect(api.count('POST /v1/media/uploads/:id/confirm')).toBe(1);
  });

  it('a new form has no cover; an edit leaves the cover out so the current one stays', () => {
    expect(blankEventForm().coverUploadId).toBeNull();
    expect(
      JSON.parse(JSON.stringify({ ...blankEventForm(), coverUploadId: undefined })),
    ).not.toHaveProperty('coverUploadId');
  });
});
