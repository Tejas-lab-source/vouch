// @ts-check
import { keys } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { GameBar } from '../src/features/games/GameBar.jsx';
import { GameCard } from '../src/features/games/GameCard.jsx';
import { GameSettings } from '../src/features/games/GameSettings.jsx';

const CONVERSATION = '01936f3e-8a4b-7c2d-9e1f-000000000301';

/** @param {object} over */
const view = (over = {}) => ({
  gameId: '01936f3e-8a4b-7c2d-9e1f-000000000302',
  conversationId: CONVERSATION,
  game: 'would_you_rather',
  intensity: 'chill',
  deck: 'general',
  lang: 'en',
  status: 'active',
  youAre: 0,
  expiresAt: null,
  endedReason: null,
  step: 'pick',
  round: 0,
  rounds: 5,
  awaiting: 'you',
  tally: 0,
  prompt: { t: 'Beach or mountains?', o: ['Beach', 'Mountains'] },
  clue: null,
  asked: 0,
  guesses: 0,
  target: null,
  statements: null,
  mine: {},
  reveals: [],
  results: null,
  done: false,
  ...over,
});

/** @param {import('react').ReactNode} children @param {{ game?: any, flags?: Record<string, boolean>, settings?: any }} [options] */
function wrap(children, { game = null, flags = { 'chat.games.v1': true }, settings } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(['vouch', 'games', CONVERSATION], game);
  queryClient.setQueryData([...keys.config(), true], { flags });
  if (settings) queryClient.setQueryData(['vouch', 'games', 'settings'], settings);
  const calls = /** @type {{ url: string, method: string }[]} */ ([]);
  const client = {
    call: vi.fn(async (/** @type {any} */ endpoint) => {
      calls.push({ url: String(endpoint.path), method: String(endpoint.method) });
      return { game: null };
    }),
  };
  const services = /** @type {any} */ ({
    client,
    registry: createFeatureRegistry([]),
    session: { accessToken: () => 'token', subscribe: () => () => {} },
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
  return { ...utils, calls };
}

describe('chat games on the web (Phase 22)', () => {
  it('nothing is shown while chat.games.v1 is off', () => {
    const { container } = wrap(<GameBar conversationId={CONVERSATION} />, {
      game: view(),
      flags: {},
    });
    expect(container.textContent).toBe('');
  });

  it('an active game always shows Skip and End, whoever is up, and never the word "lost"', () => {
    for (const awaiting of ['you', 'them']) {
      const { unmount } = wrap(<GameBar conversationId={CONVERSATION} />, {
        game: view({ awaiting }),
      });
      expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'End game' })).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/\b(lost|lose|loser|streak|penalt)/i);
      unmount();
    }
  });

  it('the invitee sees "Let us play" and "Maybe later"; the inviter only waits', () => {
    const { unmount } = wrap(<GameBar conversationId={CONVERSATION} />, {
      game: view({ status: 'invited', youAre: 1, awaiting: 'you', step: null }),
    });
    expect(screen.getByRole('button', { name: 'Let us play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Maybe later' })).toBeTruthy();
    unmount();
    wrap(<GameBar conversationId={CONVERSATION} />, {
      game: view({ status: 'invited', youAre: 0, awaiting: 'them', step: null }),
    });
    expect(screen.queryByRole('button', { name: 'Let us play' })).toBeNull();
    expect(screen.getByText(/Nothing happens if they would rather not/)).toBeTruthy();
  });

  it('a pick game shows the prompt and its options; Truth or Dare shows the in-chat dare rules', () => {
    const { unmount } = wrap(<GameBar conversationId={CONVERSATION} />, { game: view() });
    expect(screen.getByText('Beach or mountains?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Beach' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mountains' })).toBeTruthy();
    unmount();
    wrap(<GameBar conversationId={CONVERSATION} />, {
      game: view({ game: 'truth_or_dare', step: 'choose', prompt: null }),
    });
    expect(screen.getByRole('button', { name: 'Truth' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dare' })).toBeTruthy();
    expect(screen.getByText(/no photos, no meeting/)).toBeTruthy();
  });

  it('a pick sends one action', async () => {
    const { calls } = wrap(<GameBar conversationId={CONVERSATION} />, { game: view() });
    fireEvent.click(screen.getByRole('button', { name: 'Mountains' }));
    await vi.waitFor(() => expect(calls.length).toBe(1));
  });

  it('cards: a reveal, a decline ("Maybe later") and a report button on each; unknown cards show nothing', () => {
    const onReport = vi.fn();
    const base = { conversationId: CONVERSATION, seq: 7 };
    const { container, unmount } = wrap(
      <GameCard
        message={{ ...base, body: '{"c":"reveal","r":0,"p":[1,1],"same":true}' }}
        onReport={onReport}
      />,
      { game: view() },
    );
    expect(screen.getByText('You both picked the same')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Report this card' }));
    expect(onReport).toHaveBeenCalledWith(7);
    unmount();
    wrap(<GameCard message={{ ...base, body: '{"c":"later"}' }} />, { game: view() });
    expect(screen.getByText('Maybe later.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/declin|reject|refus/i);
    unmount();
    const bad = wrap(<GameCard message={{ ...base, body: 'not json' }} />, { game: view() });
    expect(bad.container.textContent).toBe('');
    expect(container).toBeTruthy();
  });

  it('settings: Flirty games starts off and says it needs both people', () => {
    wrap(<GameSettings />, { settings: { flirty: false, nudges: true } });
    const flirty = /** @type {HTMLInputElement} */ (
      screen.getByRole('checkbox', { name: /Flirty games/ })
    );
    expect(flirty.checked).toBe(false);
    expect(screen.getByText(/only when both of you turn it on/i)).toBeTruthy();
    expect(
      /** @type {HTMLInputElement} */ (screen.getByRole('checkbox', { name: /Game suggestions/ }))
        .checked,
    ).toBe(true);
  });
});
