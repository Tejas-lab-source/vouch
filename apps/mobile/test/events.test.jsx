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
    Image: (/** @type {any} */ { source, accessibilityLabel }) =>
      React.createElement('img', { src: source?.uri, alt: accessibilityLabel ?? '' }),
    Linking: {},
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock('expo-router', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('lucide-react-native', () => ({ Check: () => null }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: async () => ({ canceled: true }) }));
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
    Sheet: (/** @type {any} */ { children }) => React.createElement('section', null, children),
    Input: () => null,
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20],
      radius: { card: 8, pill: 99, input: 8, chip: 99 },
      minTouchTarget: 44,
      font: () => ({}),
    }),
  };
});

const { EventCard } = await import('../src/features/events/EventCard.jsx');
const { ReportSheet } = await import('../src/features/events/ReportSheet.jsx');
const { TrustedContact } = await import('../src/features/events/TrustedContact.jsx');
const { EventForm } = await import('../src/features/events/EventForm.jsx');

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

const event = {
  eventId: '01936f3e-8a4b-7c2d-9e1f-000000000401',
  title: 'Board games night',
  emoji: '🎲',
  startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  area: 'Koramangala',
  city: 'Bengaluru',
  cost: { kind: 'upfront', amountInr: 500 },
  womenOnly: true,
  alcohol: true,
  minAge: 21,
  badge: 'verified_organiser',
  goingCount: 4,
  full: true,
  clubEvent: false,
};

describe('events (mobile)', () => {
  it('a card shows area and city, cost, badge and who is going, never an address', () => {
    const html = inApp(<EventCard event={event} onOpen={() => {}} />);
    expect(html).toContain('Koramangala, Bengaluru');
    expect(html).toContain('₹500 to the host');
    expect(html).toContain('Verified organiser');
    expect(html).toContain('Women-only');
    expect(html).toContain('Alcohol, 21+');
    expect(html).toContain('Full');
    expect(html).toContain('4 verified students going');
    expect(html).toContain('aria-label="Board games night"');
    expect(html.toLowerCase()).not.toContain('address');
  });

  it('the report sheet offers the reasons', () => {
    const html = inApp(<ReportSheet eventId={event.eventId} target="event" onClose={() => {}} />);
    expect(html).toContain('Scam or fake event');
    expect(html).toContain('Harassment or threats');
  });

  it('the trusted contact shows to its owner with change and remove, or an add button', () => {
    const none = inApp(<TrustedContact value={null} />);
    expect(none).toContain('Trusted contact');
    expect(none).toContain('No trusted contact yet.');
    expect(none).toContain('Add a trusted contact');
    expect(none).toContain('never contacts them');
    const set = inApp(<TrustedContact value={{ name: 'Asha', contact: 'asha@example.com' }} />);
    expect(set).toContain('Asha · asha@example.com');
    expect(set).toContain('Change');
    expect(set).toContain('Remove contact');
  });

  it('a card shows the checked cover image the server sends', () => {
    const html = inApp(
      <EventCard
        event={{ ...event, coverUrl: 'https://cdn.example/events/k/c_400.webp' }}
        onOpen={() => {}}
      />,
    );
    expect(html).toContain('src="https://cdn.example/events/k/c_400.webp"');
  });

  it('the form offers a cover image and says it is checked before going live', () => {
    const html = inApp(<EventForm onDone={() => {}} />);
    expect(html).toContain('Cover image (optional)');
    expect(html).toContain('Checked like a profile photo before your event can go live');
    expect(html).toContain('Choose a cover image');
    expect(html).not.toContain('Remove cover image');
  });
});
