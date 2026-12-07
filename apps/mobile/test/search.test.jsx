// @ts-check
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Host stubs: the screens' own logic and strings are what is under test, not React Native.
vi.mock('react-native', async () => {
  const React = await import('react');
  const host =
    (/** @type {string} */ tag) =>
    (
      /** @type {any} */ {
        children,
        accessibilityLabel,
        accessibilityRole,
        accessibilityState,
        disabled,
      },
    ) =>
      React.createElement(
        tag,
        {
          'aria-label': accessibilityLabel,
          'data-role': accessibilityRole,
          'aria-checked': accessibilityState?.checked,
          disabled,
        },
        children,
      );
  return {
    View: host('div'),
    Text: host('span'),
    Pressable: host('button'),
    ScrollView: host('div'),
    Linking: {},
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock('expo-router', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('lucide-react-native', () => ({ Check: () => null }));
vi.mock('../src/entities/profile-card/ProfileCard.jsx', async () => {
  const React = await import('react');
  return {
    ProfileCard: (/** @type {any} */ { card, badges }) =>
      React.createElement('article', null, card.name, badges),
  };
});
vi.mock('../src/features/card-safety/CardSafetyActions.jsx', () => ({
  CardSafetyActions: () => null,
}));
vi.mock('@vouch/ui-native', async () => {
  const React = await import('react');
  const text = (/** @type {any} */ { children }) => React.createElement('span', null, children);
  return {
    Text: text,
    Chip: text,
    Icon: () => null,
    Card: (/** @type {any} */ { children }) => React.createElement('section', null, children),
    Button: (/** @type {any} */ { title, disabled }) =>
      React.createElement('button', { disabled }, title),
    Skeleton: () => React.createElement('i', null, 'skeleton'),
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20],
      radius: { card: 8, pill: 99, input: 8, chip: 99 },
      minTouchTarget: 44,
      font: () => ({}),
    }),
  };
});

const { DiscoverabilityChoice } = await import('../src/features/search/DiscoverabilityChoice.jsx');
const { SearchResults } = await import('../src/widgets/search/SearchResults.jsx');

/** @param {import('react').ReactNode} children */
const inApp = (children) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider
        services={/** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) })}
      >
        {children}
      </AppServicesProvider>
    </QueryClientProvider>,
  );

describe('who can find me in Search (mobile)', () => {
  it('preselects nothing before the person chooses, and says to choose', () => {
    const html = inApp(<DiscoverabilityChoice value={null} />);
    expect(html).toContain('Nobody');
    expect(html).toContain('My college');
    expect(html).toContain('All colleges');
    expect(html).toContain('Choose one to continue.');
    expect(html).not.toContain('aria-checked="true"');
  });

  it('marks only the saved choice', () => {
    const html = inApp(<DiscoverabilityChoice value="my_college" />);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(
      /aria-label="My college"[^>]*aria-checked="true"|aria-checked="true"[^>]*aria-label="My college"/,
    );
    expect(html).not.toContain('Choose one to continue.');
  });
});

describe('search results (mobile)', () => {
  /** @param {string} id @param {any} extra */
  const item = (id, extra = {}) => ({
    card: { userId: id, name: `Person ${id}`, photos: [] },
    relation: 'none',
    matchId: null,
    ...extra,
  });

  it('shows Like, Liked and "Matched · Open chat" for the three relations', () => {
    const html = inApp(
      <SearchResults
        results={[
          item('a'),
          item('b', { relation: 'liked' }),
          item('c', { relation: 'matched', matchId: 'm1' }),
        ]}
      />,
    );
    expect(html).toContain('>Like<');
    expect(html).toContain('>Liked<');
    expect(html).toContain('Matched · Open chat');
  });

  it('shows the batch year only when the server sent one, and never a count', () => {
    const html = inApp(<SearchResults results={[item('a', { gradYear: 2027 }), item('b')]} />);
    expect(html).toContain('Batch of 2027');
    expect(html.match(/Batch of/g)).toHaveLength(1);
    expect(html).not.toMatch(/\b2 (results|people)\b|results found|matches found/i);
  });
});
