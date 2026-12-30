// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  eventWhen,
  postShareUrl,
  replaceGossipPost,
  uploadClubImage,
  useFeed,
  useGossipReaction,
  useInterest,
} from '../src/index.js';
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

  it('uploads a club image: prepare, create, send to the API, confirm', async () => {
    const api = fakeApi({
      'PUT /v1/media/uploads/:id/content': () => [200, { uploadId: ID(5), stored: true }],
      'POST /v1/media/uploads/:id/confirm': () => [202, { uploadId: ID(5), status: 'processing' }],
    });
    const io = {
      prepare: vi.fn(async () => ({
        body: new Blob(['b'], { type: 'image/jpeg' }),
        contentType: /** @type {const} */ ('image/jpeg'),
        sizeBytes: 3,
      })),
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
    expect(api.count('PUT /v1/media/uploads/:id/content')).toBe(1); // ADR 0146: through the API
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

describe('gossip reactions update the club feed (Phase 25)', () => {
  const gossip = {
    id: ID(500),
    nickname: 'Owl',
    body: 'Tea',
    postedAt: '2026-12-01T10:00:00Z',
    reactions: { laugh: 0, fire: 0, wow: 0, coffee: 0, eyes: 0 },
    myReaction: null,
    mine: false,
  };

  it('replaces the gossip card in the feed cache with the answer of the reaction', async () => {
    const api = fakeApi({
      'GET /v1/feed': (_b, n) => [
        200,
        {
          pinned: [],
          items: [post(1)],
          gossip: [
            n === 0
              ? { kind: 'gossip', ...gossip }
              : {
                  kind: 'gossip',
                  ...gossip,
                  myReaction: 'coffee',
                  reactions: { ...gossip.reactions, coffee: 5 },
                },
          ],
          nextCursor: null,
        },
      ],
      'PUT /v1/gossip/posts/:id/reaction': () => [
        200,
        { ...gossip, reactions: { ...gossip.reactions, coffee: 5 }, myReaction: 'coffee' },
      ],
    });
    const { result } = renderHook(() => ({ feed: useFeed(), reaction: useGossipReaction() }), {
      wrapper: wrapper(api).Wrapper,
    });
    await waitFor(() => expect(result.current.feed.gossip).toHaveLength(1));
    await act(() => result.current.reaction.react.mutateAsync({ id: ID(500), reaction: 'coffee' }));
    await waitFor(() => expect(result.current.feed.gossip[0]?.myReaction).toBe('coffee'));
    expect(result.current.feed.gossip[0]?.kind).toBe('gossip');
    expect(api.count('GET /v1/feed')).toBeGreaterThan(1);
  });

  it('replaceGossipPost keeps other data untouched', () => {
    const data = { pages: [{ items: [{ postId: 'x' }], gossip: [{ kind: 'gossip', ...gossip }] }] };
    const same = replaceGossipPost(data, { id: 'other' });
    expect(same).toBe(data);
    const next = /** @type {any} */ (replaceGossipPost(data, { ...gossip, myReaction: 'fire' }));
    expect(next.pages[0].gossip[0]).toMatchObject({ kind: 'gossip', myReaction: 'fire' });
    expect(next.pages[0].items).toBe(data.pages[0].items);
  });
});
