// @ts-check
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { keys } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Host stubs: the screens' own logic and strings are what is under test, not React Native.
vi.mock('react-native', async () => {
  const React = await import('react');
  const host =
    (/** @type {string} */ tag) =>
    (/** @type {any} */ { children, accessibilityLabel, accessibilityRole, value, placeholder }) =>
      React.createElement(
        tag,
        { 'aria-label': accessibilityLabel, 'data-role': accessibilityRole, value, placeholder },
        children,
      );
  return {
    View: host('div'),
    Text: host('span'),
    Pressable: host('button'),
    TextInput: host('input'),
    Switch: (/** @type {any} */ { accessibilityLabel, value }) =>
      React.createElement('input', {
        type: 'checkbox',
        'aria-label': accessibilityLabel,
        checked: value,
        readOnly: true,
      }),
  };
});
vi.mock('@vouch/ui-native', async () => {
  const React = await import('react');
  const text = (/** @type {any} */ { children }) => React.createElement('span', null, children);
  return {
    Text: text,
    Card: (/** @type {any} */ { children }) => React.createElement('section', null, children),
    Button: (/** @type {any} */ { title, disabled }) =>
      React.createElement('button', { disabled }, title),
    Sheet: (/** @type {any} */ { open, children }) =>
      open ? React.createElement('div', null, children) : null,
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20],
      radius: { card: 8, pill: 99, input: 8, chip: 99, button: 8 },
      font: () => ({}),
    }),
  };
});

const { GameBar } = await import('../src/features/games/GameBar.jsx');
const { GameCard } = await import('../src/features/games/GameCard.jsx');
const { GameSettings } = await import('../src/features/games/GameSettings.jsx');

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
function inApp(children, { game = null, flags = { 'chat.games.v1': true }, settings } = {}) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['vouch', 'games', CONVERSATION], game);
  // A static render has no session, so the config key is the signed-out one.
  queryClient.setQueryData([...keys.config(), false], { flags });
  if (settings) queryClient.setQueryData(['vouch', 'games', 'settings'], settings);
  const services = /** @type {any} */ ({
    client: {},
    registry: createFeatureRegistry([]),
    session: { accessToken: () => null, subscribe: () => () => {} },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <AppServicesProvider services={services}>{children}</AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('chat games (mobile, Phase 22)', () => {
  it('shows nothing while chat.games.v1 is off', () => {
    expect(inApp(<GameBar conversationId={CONVERSATION} />, { game: view(), flags: {} })).toBe('');
  });

  it('with no game it offers "Play a game"; an open game always shows Skip and End', () => {
    expect(inApp(<GameBar conversationId={CONVERSATION} />)).toContain('Play a game');
    for (const awaiting of ['you', 'them']) {
      const html = inApp(<GameBar conversationId={CONVERSATION} />, { game: view({ awaiting }) });
      expect(html).toContain('>Skip<');
      expect(html).toContain('>End game<');
      expect(html).not.toMatch(/\b(lost|lose|loser|streak|penalt)/i);
    }
  });

  it('the invitee can accept or say "Maybe later"; the inviter only waits', () => {
    const invitee = inApp(<GameBar conversationId={CONVERSATION} />, {
      game: view({ status: 'invited', youAre: 1, step: null }),
    });
    expect(invitee).toContain('Let us play');
    expect(invitee).toContain('Maybe later');
    const inviter = inApp(<GameBar conversationId={CONVERSATION} />, {
      game: view({ status: 'invited', youAre: 0, awaiting: 'them', step: null }),
    });
    expect(inviter).not.toContain('Let us play');
    expect(inviter).toContain('Nothing happens if they would rather not');
  });

  it('shows the prompt with its options, and the in-chat dare rules for Truth or Dare', () => {
    const pick = inApp(<GameBar conversationId={CONVERSATION} />, { game: view() });
    expect(pick).toContain('Beach or mountains?');
    expect(pick).toContain('>Beach<');
    expect(pick).toContain('>Mountains<');
    const tod = inApp(<GameBar conversationId={CONVERSATION} />, {
      game: view({ game: 'truth_or_dare', step: 'choose', prompt: null }),
    });
    expect(tod).toContain('>Truth<');
    expect(tod).toContain('>Dare<');
    expect(tod).toContain('no photos, no meeting');
  });

  it('cards: a reveal with Report, a quiet "Maybe later", nothing for a broken card', () => {
    const base = { conversationId: CONVERSATION, seq: 7 };
    const reveal = inApp(
      <GameCard
        message={{ ...base, body: '{"c":"reveal","r":0,"p":[1,1],"same":true}' }}
        onReport={() => {}}
      />,
      { game: view() },
    );
    expect(reveal).toContain('You both picked the same');
    expect(reveal).toContain('Report this card');
    const later = inApp(<GameCard message={{ ...base, body: '{"c":"later"}' }} />, {
      game: view(),
    });
    expect(later).toContain('Maybe later.');
    expect(later).not.toMatch(/declin|reject|refus/i);
    expect(inApp(<GameCard message={{ ...base, body: 'nope' }} />, { game: view() })).toBe('');
  });

  it('settings: Flirty games starts off and says it needs both people', () => {
    const html = inApp(<GameSettings />, { settings: { flirty: false, nudges: true } });
    expect(html).toContain('Flirty games');
    expect(html).toContain('only when both of you turn it on');
    expect(html).toMatch(/aria-label="Flirty games"[^>]*>|<input[^>]*aria-label="Flirty games"/);
    expect(html).not.toMatch(/aria-label="Flirty games"[^>]*checked/);
  });
});
