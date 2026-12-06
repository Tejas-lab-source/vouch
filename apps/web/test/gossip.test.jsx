// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { GossipConsent } from '../src/features/gossip/GossipConsent.jsx';
import { GossipSupport } from '../src/features/gossip/GossipSupport.jsx';
import { GossipCard } from '../src/widgets/gossip/GossipCard.jsx';

const post = {
  id: '01936f3e-8a4b-7c2d-9e1f-000000000201',
  nickname: 'Night Owl',
  body: 'The library AC finally works.',
  postedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
  reactions: { laugh: 1, fire: 2, wow: 0, coffee: 0, eyes: 0 },
  myReaction: null,
  mine: false,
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

describe('Gossip (Phase 19)', () => {
  it('a card shows the nickname, text, age and counts, and nothing about an author', () => {
    wrap(<GossipCard post={post} />);
    expect(screen.getByText('Night Owl')).toBeTruthy();
    expect(screen.getByText('The library AC finally works.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fire: 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Report' })).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/author/i);
  });

  it('the feed version carries the distinct label', () => {
    wrap(<GossipCard post={post} compact />);
    expect(screen.getByText('☕ Gossip')).toBeTruthy();
  });

  it('your own post has no Report button', () => {
    wrap(<GossipCard post={{ ...post, mine: true }} />);
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull();
  });

  it('the report dialog lists reasons and can be cancelled', () => {
    wrap(<GossipCard post={post} />);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(screen.getByRole('button', { name: 'Threat' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Threat' })).toBeNull();
  });

  it('consent shows the exact line and stays disabled until the box is ticked', () => {
    wrap(<GossipConsent consentVersion="2026-12-draft" />);
    expect(
      screen.getByText(
        'Anonymous to students. Not anonymous to Vouch. Threats and illegal content will be acted on and may be shared with authorities.',
      ),
    ).toBeTruthy();
    const button = screen.getByRole('button', { name: 'I understand and agree' });
    expect(/** @type {HTMLButtonElement} */ (button).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(/** @type {HTMLButtonElement} */ (button).disabled).toBe(false);
  });

  it('support screens do not blame the person', () => {
    wrap(<GossipSupport kind="self_harm" />);
    expect(screen.getByRole('heading', { name: 'You are not alone' })).toBeTruthy();
  });
});
