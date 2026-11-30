// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { PostCard } from '../src/widgets/club-post/PostCard.jsx';

const ID = '01936f3e-8a4b-7c2d-9e1f-000000000101';
const post = {
  postId: ID,
  club: {
    clubId: '01936f3e-8a4b-7c2d-9e1f-000000000001',
    name: 'Robotics',
    category: 'tech',
    collegeName: 'Northfield',
    official: false,
    logo: null,
  },
  kind: 'event',
  body: 'Bring your laptops.',
  links: [{ url: 'https://northfield.example.edu/robotics', host: 'northfield.example.edu' }],
  images: [],
  event: {
    title: 'Demo day',
    startsAt: '2026-12-05T10:00:00Z',
    endsAt: null,
    venue: 'Lab 2',
    city: null,
    registration: { url: 'https://forms.example.org/demo', host: 'forms.example.org' },
  },
  audience: 'all',
  publishedAt: '2026-12-01T10:00:00Z',
  editedAt: null,
  interestCount: 4,
  interested: false,
  pinned: false,
  ended: false,
};

function renderCard() {
  const services = /** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider services={services}>
        <MemoryRouter>
          <PostCard post={post} />
        </MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('club post card (Phase 15B)', () => {
  it('shows the club, the event, links with their domains and a count; no person', () => {
    renderCard();
    expect(screen.getByRole('link', { name: 'Robotics' }).getAttribute('href')).toBe(
      '/clubs/01936f3e-8a4b-7c2d-9e1f-000000000001',
    );
    expect(screen.getByRole('heading', { name: 'Demo day' })).toBeTruthy();
    expect(screen.getByText('(forms.example.org)')).toBeTruthy();
    expect(screen.getByText('(northfield.example.edu)')).toBeTruthy();
    const register = screen.getByRole('link', { name: /Register/ });
    expect(register.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText('4 interested')).toBeTruthy();
    expect(screen.queryByText(/comment/i)).toBeNull();
    expect(screen.queryByText(/message/i)).toBeNull();
  });

  it('the menu offers the club page, Hide this club, Report post and Report club', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for this post' }));
    for (const name of ['Hide this club', 'Report post', 'Report club']) {
      expect(screen.getAllByRole('button').some((b) => b.textContent?.includes(name))).toBe(true);
    }
    expect(screen.getByRole('link', { name: 'Open club page' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Report post/ }));
    expect(screen.getByRole('radio', { name: 'Scam or fake fees' })).toBeTruthy();
  });
});
