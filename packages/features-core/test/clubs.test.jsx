// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { eventWhen, postShareUrl, uploadClubImage, useFeed, useInterest } from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const ID = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-${String(n).padStart(12, '0')}`;
const club = {
  clubId: ID(1),
  name: 'Robotics',
  category: 'tech',
  collegeName: 'Northfield',
  official: false,
  logo: null,
};
/** @param {number} n @param {Partial<any>} [over] */
const post = (n, over = {}) => ({
  postId: ID(100 + n),
  club,
  kind: 'update',
  body: `Post ${n}`,
  links: [],
  images: [],
  event: null,
  audience: 'all',
  publishedAt: '2026-12-01T10:00:00Z',
  editedAt: null,
  interestCount: 0,
  interested: false,
  pinned: false,
  ended: false,
  ...over,
});

describe('club feed hooks (Phase 15B)', () => {
  it('pages the feed with the cursor; pinned posts come from the first page', async () => {
    const api = fakeApi({
      'GET /v1/feed': (_b, n, url) =>
        n === 0
          ? [200, { pinned: [post(9, { pinned: true })], items: [post(1)], nextCursor: 'c1' }]
          : (expect(url.searchParams.get('cursor')).toBe('c1'),
            [200, { pinned: [], items: [post(2)], nextCursor: null }]),
    });
    const { result } = renderHook(() => useFeed({ kind: 'update' }), {
      wrapper: wrapper(api).Wrapper,
    });
    await waitFor(() => expect(result.current.posts).toHaveLength(1));
    expect(result.current.pinned.map((/** @type {any} */ p) => p.postId)).toEqual([ID(109)]);
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.posts).toHaveLength(2));
    expect(result.current.pinned).toHaveLength(1);
    expect(api.calls[0]?.route).toBe('GET /v1/feed');
  });

  it('"Interested" shows at once and rolls back when the server refuses', async () => {
    let fail = false;
    const api = fakeApi({
      'GET /v1/feed': () => [200, { pinned: [], items: [post(1)], nextCursor: null }],
      'POST /v1/feed/posts/:id/interest': async () => {
        await new Promise((r) => setTimeout(r, 50));
        return fail
          ? [429, { error: { code: 'RATE_LIMITED', message: 'x' } }]
          : [200, { interested: true, interestCount: 7 }];
      },
    });
    const { result } = renderHook(() => ({ feed: useFeed(), interest: useInterest() }), {
      wrapper: wrapper(api).Wrapper,
    });
    await waitFor(() => expect(result.current.feed.posts).toHaveLength(1));
    act(() => result.current.interest.mutate({ postId: ID(101), interested: true }));
    await waitFor(() => expect(result.current.feed.posts[0]?.interested).toBe(true));
    await waitFor(() => expect(result.current.feed.posts[0]?.interestCount).toBe(7));

    fail = true;
    act(() => result.current.interest.mutate({ postId: ID(101), interested: true }));
    await waitFor(() => expect(result.current.interest.isError).toBe(true));
    expect(result.current.feed.posts[0]?.interested).toBe(false);
  });

  it('uploads a club image: prepare, presign, put, confirm', async () => {
    const api = fakeApi({
      'POST /v1/media/uploads/:id/confirm': () => [202, { uploadId: ID(5), status: 'processing' }],
    });
    const io = {
      prepare: vi.fn(async () => ({
        body: 'b',
        contentType: /** @type {const} */ ('image/jpeg'),
        sizeBytes: 3,
      })),
      put: vi.fn(async () => {}),
    };
    const create = vi.fn(async () => ({
      uploadId: ID(5),
      url: 'http://s3/u',
      method: 'PUT',
      headers: { 'content-type': 'image/jpeg' },
      expiresAt: '2026-12-01T10:00:00Z',
    }));
    const id = await uploadClubImage({ client: api.client, io, file: {}, create });
    expect(id).toBe(ID(5));
    expect(create).toHaveBeenCalledWith({ contentType: 'image/jpeg', sizeBytes: 3 });
    expect(io.put).toHaveBeenCalledOnce();
    expect(api.count('POST /v1/media/uploads/:id/confirm')).toBe(1);
  });

  it('formats share links and event times', () => {
    expect(postShareUrl('https://app.vouch.example/', ID(1))).toBe(
      `https://app.vouch.example/feed/posts/${ID(1)}`,
    );
    const text = eventWhen({ startsAt: '2026-12-05T13:30:00Z', endsAt: null }, 'en-IN');
    expect(text).toMatch(/5/);
  });
});
