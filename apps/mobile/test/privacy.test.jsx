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
    Pressable: host('button'),
    ScrollView: host('div'),
    Switch: host('input'),
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock('expo-router', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => '/settings/privacy',
}));
vi.mock('expo-image', async () => {
  const React = await import('react');
  return { Image: () => React.createElement('img') };
});
vi.mock('@vouch/ui-native', async () => {
  const React = await import('react');
  const text = (/** @type {any} */ { children }) => React.createElement('span', null, children);
  return {
    Text: text,
    Button: (/** @type {any} */ { title }) => React.createElement('button', null, title),
    Chip: text,
    StatusBadge: text,
    GraduationCap: () => null,
    Icon: () => null,
    Lock: () => null,
    icons: new Proxy({}, { get: () => () => null }),
    Skeleton: () => React.createElement('i', null, 'skeleton'),
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20],
      radius: { card: 8, pill: 99 },
      shadow: { card: {} },
      minTouchTarget: 44,
    }),
  };
});

const { ModeChoice } = await import('../src/features/profile-privacy/ProfilePrivacy.jsx');
const { ProfileCard } = await import('../src/entities/profile-card/ProfileCard.jsx');

describe('privacy settings (mobile)', () => {
  it('preselects nothing when the person has not chosen', () => {
    const html = renderToStaticMarkup(
      <ModeChoice value={null} onChoose={() => {}} privateAvailable unavailableReason={null} />,
    );
    expect(html).toContain('Public');
    expect(html).toContain('Private');
    expect(html).not.toContain('aria-checked="true"');
  });

  it('disables Private and says how to fix it when no cover is possible', () => {
    const html = renderToStaticMarkup(
      <ModeChoice
        value="public"
        onChoose={() => {}}
        privateAvailable={false}
        unavailableReason="no_face_verification"
      />,
    );
    expect(html).toMatch(/aria-label="Private"[^>]*disabled/);
    expect(html).toContain('Verify your face first');
    expect(html).toContain('Verify your face to go Private');
  });

  it('shows no verify button for other reasons', () => {
    const html = renderToStaticMarkup(
      <ModeChoice
        value="public"
        onChoose={() => {}}
        privateAvailable={false}
        unavailableReason="no_photo"
      />,
    );
    expect(html).not.toContain('Verify your face to go Private');
  });
});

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

describe('preview card (mobile)', () => {
  const base = {
    userId: 'u1',
    name: 'Asha',
    age: 21,
    gender: 0,
    collegeName: 'IIT Delhi',
    bio: null,
    photos: [{ w400: 'https://cdn/x-400', w1080: 'https://cdn/x-1080' }],
    sections: [],
  };

  it('shows the lock teaser with the hidden photo count', () => {
    const html = inApp(
      <ProfileCard
        card={
          /** @type {any} */ ({ ...base, view: 'preview', lockedPhotos: 3, lockedDetails: true })
        }
      />,
    );
    expect(html).toContain('3 more photos and details unlock when you match');
  });

  it('shows no teaser on a full card', () => {
    const html = inApp(<ProfileCard card={/** @type {any} */ ({ ...base, view: 'full' })} />);
    expect(html).not.toContain('🔒');
  });
});
