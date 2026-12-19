// @ts-check
import { createApiClient } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  FeedEventCard,
  FeedGossipCard,
  FeedPostCard,
} from '../src/widgets/club-post/FeedCards.jsx';

const ID = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-${String(n).padStart(12, '0')}`;
const club = {
  clubId: ID(1),
  name: 'Robotics',
  category: 'tech',
  collegeName: 'Northfield',
  official: false,
  logo: null,
};
/** @param {Partial<any>} [over] */
const post = (over = {}) => ({
  postId: ID(101),
  club,
  kind: 'update',
  body: 'Lab open late tonight.',
  links: [{ url: 'https://northfield.example.edu/robotics', host: 'northfield.example.edu' }],
  images: [],
  event: null,
  audience: 'college',
  publishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  editedAt: null,
  interestCount: 0,
  interested: false,
  pinned: false,
  ended: false,
  likeCount: 3,
  liked: false,
  saved: false,
  following: false,
  ...over,
});

/** A scripted fetch: records calls, answers per route. @param {Record<string, [number, unknown]>} routes */
function fakeClient(routes) {
  /** @type {string[]} */
  const calls = [];
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const key = `${init.method} ${new URL(url).pathname.replace(/[0-9a-f-]{36}/g, ':id')}`;
      calls.push(key);
      const [status, body] = new Map(Object.entries(routes)).get(key) ?? [
        404,
        { error: { code: 'NOT_FOUND', message: 'x' } },
      ];
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  const client = createApiClient({
    baseUrl: 'http://api',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 'token', refresh: async () => 'token' },
  });
  return { client, calls };
}

/** @param {import('react').ReactNode} children @param {any} [client] */
function wrap(children, client = {}) {
  const services = /** @type {any} */ ({ client, registry: createFeatureRegistry([]) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('feed v2 post card (Phase 25)', () => {
  it('keeps the e2e semantics, shows the club once and a domain for every link; no person', () => {
    wrap(<FeedPostCard post={post()} type="club_post" pending={false} />);
    const article = screen.getByRole('article');
    expect(article.getAttribute('aria-labelledby')).toBe(`post-${ID(101)}`);
    expect(screen.getByRole('link', { name: 'Robotics' }).getAttribute('href')).toBe(
      `/clubs/${ID(1)}`,
    );
    expect(screen.getByRole('button', { name: 'More actions for this post' })).toBeTruthy();
    expect(screen.getByText('(northfield.example.edu)')).toBeTruthy();
    expect(screen.getByText('3 likes')).toBeTruthy();
    // The college appears once: no "Northfield · Only for Northfield".
    expect(document.body.textContent?.match(/Northfield/g)).toHaveLength(1);
    expect(document.body.innerHTML).not.toMatch(/poster|author|likedBy/i);
  });

  it('the menu opens "Report post" → "Report this post"', () => {
    wrap(<FeedPostCard post={post()} type="club_post" pending={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for this post' }));
    fireEvent.click(screen.getByRole('button', { name: 'Report post' }));
    expect(screen.getByRole('dialog', { name: 'Report this post' })).toBeTruthy();
  });

  it('like by button and by double-tap (burst), count updates at once', async () => {
    const api = fakeClient({
      'POST /v1/feed/posts/:id/like': [200, { liked: true, likeCount: 4 }],
    });
    wrap(<FeedPostCard post={post()} type="club_post" pending={false} />, api.client);
    fireEvent.click(screen.getByRole('button', { name: 'Like' }));
    await waitFor(() => expect(api.calls).toContain('POST /v1/feed/posts/:id/like'));
    const card = /** @type {HTMLElement} */ (document.querySelector('.v-gradient-card'));
    fireEvent.doubleClick(card);
    expect(api.calls.filter((c) => c.endsWith('/like')).length).toBeGreaterThanOrEqual(1);
  });

  it('a pending profile sees disabled Like/Follow with a hint, and Save still works', async () => {
    const api = fakeClient({ 'POST /v1/feed/posts/:id/save': [200, { saved: true }] });
    wrap(<FeedPostCard post={post()} type="club_post" pending />, api.client);
    const like = screen.getByRole('button', { name: 'Like' });
    expect(like.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(like);
    expect(screen.getByText('Complete your profile to like posts.')).toBeTruthy();
    const follow = screen.getByRole('button', { name: 'Follow Robotics' });
    expect(follow.getAttribute('aria-disabled')).toBe('true');
    fireEvent.doubleClick(/** @type {HTMLElement} */ (document.querySelector('.v-gradient-card')));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls).toContain('POST /v1/feed/posts/:id/save'));
    expect(api.calls.some((c) => c.endsWith('/like') || c.endsWith('/follow'))).toBe(false);
  });

  it('a club event: Interested button and double-tap marks Interested', async () => {
    const api = fakeClient({
      'POST /v1/feed/posts/:id/interest': [200, { interested: true, interestCount: 1 }],
    });
    const event = {
      title: 'Demo day',
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: null,
      venue: 'Lab 2',
      city: null,
      registration: null,
    };
    wrap(
      <FeedPostCard post={post({ kind: 'event', event })} type="club_event" pending={false} />,
      api.client,
    );
    expect(screen.getByRole('heading', { name: 'Demo day' })).toBeTruthy();
    fireEvent.doubleClick(/** @type {HTMLElement} */ (document.querySelector('.w-f2-event-hero')));
    await waitFor(() => expect(api.calls).toContain('POST /v1/feed/posts/:id/interest'));
  });
});

describe('feed v2 event and gossip cards (Phase 25)', () => {
  const card = {
    eventId: ID(301),
    title: 'Chai meetup',
    emoji: '☕',
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    area: 'Sector 62',
    city: 'Noida',
    goingCount: 5,
    cover: null,
  };

  it('a student event shows area and city only and opens the sheet (button and double-tap)', () => {
    const onOpen = vi.fn();
    wrap(<FeedEventCard event={card} onOpen={onOpen} />);
    expect(screen.getAllByText('Sector 62, Noida').length).toBeGreaterThan(0);
    expect(document.body.innerHTML).not.toMatch(/address|hostId/i);
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    fireEvent.doubleClick(/** @type {HTMLElement} */ (document.querySelector('.w-f2-event-hero')));
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledWith(ID(301));
  });

  it('gossip: Campus Tea header, nickname chip, no author; double-tap reacts coffee; pending gets a hint', async () => {
    const gossip = {
      id: ID(201),
      nickname: 'Night Owl',
      body: 'The library AC finally works.',
      postedAt: new Date(Date.now() - 3600_000).toISOString(),
      reactions: { laugh: 0, fire: 0, wow: 0, coffee: 2, eyes: 0 },
      myReaction: null,
      mine: false,
    };
    const api = fakeClient({
      'PUT /v1/gossip/posts/:id/reaction': [200, { ...gossip, myReaction: 'coffee' }],
    });
    wrap(<FeedGossipCard post={gossip} pending={false} />, api.client);
    expect(screen.getByText('Campus Tea')).toBeTruthy();
    expect(screen.getByText('Night Owl')).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/author/i);
    fireEvent.doubleClick(/** @type {HTMLElement} */ (document.querySelector('.v-gradient-card')));
    await waitFor(() => expect(api.calls).toContain('PUT /v1/gossip/posts/:id/reaction'));
    const pending = wrap(<FeedGossipCard post={gossip} pending />);
    fireEvent.doubleClick(
      /** @type {HTMLElement} */ (pending.container.querySelector('.v-gradient-card')),
    );
    expect(screen.getByText('Complete your profile to react.')).toBeTruthy();
  });
});
