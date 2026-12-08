// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { EventCard } from '../src/features/events/EventCard.jsx';
import { ReportDialog } from '../src/features/events/ReportDialog.jsx';

const event = {
  eventId: '01936f3e-8a4b-7c2d-9e1f-000000000401',
  title: 'Board games night',
  category: 'board_games',
  emoji: '🎲',
  tier: 'low',
  startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  endsAt: new Date(Date.now() + 90_000_000).toISOString(),
  area: 'Koramangala',
  city: 'Bengaluru',
  cost: { kind: 'at_venue', amountInr: 200 },
  womenOnly: true,
  alcohol: false,
  minAge: null,
  badge: 'student_host',
  goingCount: 4,
  capacity: 10,
  full: false,
  coverUrl: null,
  mine: false,
  join: null,
  clubEvent: false,
};

/** @param {import('react').ReactNode} children */
function wrap(children) {
  const services = /** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('Events (Phase 23)', () => {
  it('a card shows area and city, the going count and the badge, and no address', () => {
    wrap(<EventCard event={event} onOpen={() => {}} />);
    expect(screen.getByText('Koramangala, Bengaluru', { exact: false })).toBeTruthy();
    expect(screen.getByText('4 verified students going')).toBeTruthy();
    expect(screen.getByText('Student host')).toBeTruthy();
    expect(screen.getByText('Women-only')).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/address/i);
  });

  it('opens the event from its title', () => {
    /** @type {string[]} */
    const opened = [];
    wrap(<EventCard event={event} onOpen={(id) => opened.push(id)} />);
    fireEvent.click(screen.getByRole('button', { name: /Board games night/ }));
    expect(opened).toEqual([event.eventId]);
  });

  it('the report dialog lists reasons and can be cancelled', () => {
    let closed = false;
    wrap(<ReportDialog eventId={event.eventId} target="event" onClose={() => (closed = true)} />);
    expect(screen.getByLabelText('Scam or fake event')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(closed).toBe(true);
  });
});
