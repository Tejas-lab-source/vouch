// @ts-check
import { keys } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ClubPageV1 } from '../src/pages/club/ClubPageV1.jsx';

const CLUB_ID = '01936f3e-8a4b-7c2d-9e1f-000000000001';

/** @param {'admin' | 'editor' | null} myRole @param {'active' | 'unclaimed'} [status] */
const clubOf = (myRole, status = 'active') => ({
  clubId: CLUB_ID,
  name: 'Robotics',
  category: 'tech',
  collegeName: 'Northfield',
  official: false,
  logo: null,
  about: 'We build robots.',
  followerCount: 12,
  following: true,
  page: {
    slug: 'robotics',
    status,
    verified: true,
    cover: null,
    recruiting: true,
    howToJoin: 'Come to Lab 2.',
    foundedYear: 2019,
    postCount: 3,
    notify: false,
    myRole,
    faculty: null,
  },
});

/** A client that answers the calls the page makes; `failTeam` makes the team load fail once. */
function fakeClient({ failTeam = false } = {}) {
  let teamFailures = failTeam ? 1 : 0;
  return {
    call: async (/** @type {any} */ endpoint) => {
      if (endpoint.id === 'getClubTeam' && teamFailures > 0) {
        teamFailures -= 1;
        throw Object.assign(new Error('offline'), { code: 'INTERNAL' });
      }
      if (endpoint.id === 'listClubEvents') {
        return {
          items: [
            {
              eventId: '01936f3e-8a4b-7c2d-9e1f-000000000099',
              clubId: CLUB_ID,
              title: 'Robot workshop',
              category: 'chai_meetup',
              startsAt: '2026-12-20T10:00:00Z',
              endsAt: '2026-12-20T12:00:00Z',
              locality: 'Kothrud',
              city: 'Pune',
              cost: { kind: 'free', amountInr: null },
              going: 2,
              capacity: 10,
              badge: 'student_host',
              status: 'live',
              coverUrl: null,
            },
          ],
          nextCursor: null,
        };
      }
      if (endpoint.id === 'getMyClubAccess') {
        return { requests: [], grants: [], eligible: true, guidelinesVersion: '2026-12-draft' };
      }
      if (endpoint.id === 'getClubTeam') {
        return {
          heads: [{ firstName: 'Asha', title: 'President', role: 'admin', verified: true }],
          editors: [],
          faculty: null,
        };
      }
      return { items: [], nextCursor: null };
    },
  };
}

/** @param {any} club @param {{ failTeam?: boolean }} [opts] */
function renderPage(club, opts) {
  const services = /** @type {any} */ ({
    client: fakeClient(opts),
    session: { accessToken: () => 'token', subscribe: () => () => {} },
    registry: createFeatureRegistry([]),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData([...keys.config(), true], { flags: { 'clubs.v1': true } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppServicesProvider services={services}>
        <MemoryRouter>
          <ClubPageV1 club={club} />
        </MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('club page v1 (Phase 26D)', () => {
  it('a follower sees the four tabs, a verified tick and no manage or post controls', () => {
    renderPage(clubOf(null));
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Posts', 'Events', 'Team', 'About']);
    expect(screen.getByRole('heading', { name: /Robotics/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /New post/i })).toBeNull();
  });

  it('a club admin also gets Manage and a New post link', () => {
    renderPage(clubOf('admin'));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toContain('Manage');
    const link = screen.getByRole('link', { name: /New post/i });
    expect(link.getAttribute('href')).toBe(`/club-posting/${CLUB_ID}`);
  });

  it('the Team tab shows first name and title only', async () => {
    renderPage(clubOf(null));
    fireEvent.click(screen.getByRole('tab', { name: 'Team' }));
    expect(await screen.findByText('Asha')).toBeTruthy();
    expect(screen.getByText(/President/)).toBeTruthy();
  });

  it('the Events tab lists the club’s events (stage E)', async () => {
    renderPage(clubOf(null));
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(await screen.findByText('Robot workshop')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Upcoming events' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Create a club event/ })).toBeNull();
  });

  it('an unclaimed page offers a claim with a required proof photo (stage E)', async () => {
    renderPage(clubOf(null, 'unclaimed'));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim this club' }));
    expect(screen.getByRole('heading', { name: 'Claim Robotics' })).toBeTruthy();
    const send = /** @type {HTMLButtonElement} */ (
      screen.getByRole('button', { name: 'Send claim' })
    );
    expect(send.disabled).toBe(true);
  });

  it('a club editor can create a club event', () => {
    renderPage(clubOf('editor'));
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(screen.getByRole('button', { name: /Create a club event/ })).toBeTruthy();
  });

  it('tabs follow the WAI-ARIA pattern: one tab stop, a labelled panel, arrow keys (stage F)', () => {
    renderPage(clubOf(null));
    const posts = screen.getByRole('tab', { name: 'Posts' });
    expect(posts.getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('tab', { name: 'Team' }).getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(posts.id);
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });
    const events = screen.getByRole('tab', { name: 'Events' });
    expect(events.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(events);
  });

  it('a failed tab load shows an error with a working retry (stage F)', async () => {
    renderPage(clubOf(null), { failTeam: true });
    fireEvent.click(screen.getByRole('tab', { name: 'Team' }));
    expect(
      await screen.findByText('That did not work. Check your internet connection and try again.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Asha')).toBeTruthy();
  });
});
