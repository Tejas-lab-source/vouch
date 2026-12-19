// @ts-check
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { keys } from '@vouch/api-client';
import {
  AppServicesProvider,
  createFeatureRegistry,
  DISCOVERY_SETTINGS_KEY,
} from '@vouch/features-core';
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
    icons: new Proxy({}, { get: () => () => null }),
    Skeleton: () => React.createElement('i', null, 'skeleton'),
    Card: text,
    Sheet: (/** @type {any} */ { open, children }) =>
      open ? React.createElement('section', null, children) : null,
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20],
      radius: { card: 8, pill: 99 },
      shadow: { card: {} },
      minTouchTarget: 44,
    }),
  };
});

const { ProfileCard } = await import('../src/entities/profile-card/ProfileCard.jsx');
const { ProfileStatusCard, actionRoute } =
  await import('../src/features/profile-status/ProfileStatus.jsx');
const { WhoCanSeeSetting } = await import('../src/features/college-privacy/WhoCanSeeSetting.jsx');

/**
 * @param {import('react').ReactNode} children
 * @param {Array<[readonly unknown[], unknown]>} [seed]
 */
const inApp = (children, seed = []) => {
  const queryClient = new QueryClient();
  for (const [key, value] of seed) queryClient.setQueryData(key, value);
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <AppServicesProvider
        services={/** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) })}
      >
        {children}
      </AppServicesProvider>
    </QueryClientProvider>,
  );
};

const item = (/** @type {string} */ key, /** @type {string} */ state, action = 'edit_bio') => ({
  key,
  state,
  action,
});

/** @param {object} profileState */
const me = (profileState) => /** @type {any} */ ({ userId: 'me', profileState });

describe('Phase 24 on mobile', () => {
  it('labels a visiting card with the college short name (D1)', () => {
    const html = inApp(
      <ProfileCard
        card={
          /** @type {any} */ ({
            userId: 'u1',
            name: 'Asha',
            age: 21,
            gender: 0,
            collegeName: 'Delhi Technological University',
            collegeShortName: 'DTU',
            bio: null,
            photos: [],
            sections: [],
            visiting: true,
          })
        }
      />,
    );
    expect(html).toContain('Visiting from DTU');
  });

  it('shows no visiting label on a home-campus card', () => {
    const html = inApp(
      <ProfileCard
        card={
          /** @type {any} */ ({
            userId: 'u1',
            name: 'Asha',
            age: 21,
            gender: 0,
            collegeName: 'IIT Delhi',
            bio: null,
            photos: [],
            sections: [],
          })
        }
      />,
    );
    expect(html).not.toContain('Visiting from');
  });

  it('shows the completion hub for a pending profile, with the server percentage (D3)', () => {
    const html = inApp(<ProfileStatusCard />, [
      [
        keys.me(),
        me({
          status: 'pending',
          completion: {
            percent: 67,
            done: 6,
            total: 9,
            items: [
              item('name', 'done'),
              item('photos', 'in_review', 'add_photos'),
              item('bio', 'missing'),
            ],
            optional: [{ key: 'lifestyle', state: 'missing' }],
          },
          hidden: null,
          showActivation: false,
        }),
      ],
    ]);
    expect(html).toContain('Complete your profile');
    expect(html).toContain('67% complete');
    expect(html).toContain('6 of 9 done');
    expect(html).toContain('Photo being checked');
    expect(html).toContain('A short bio');
    expect(html).toContain('Continue setup');
  });

  it('shows only the safe reason for a hidden profile (D11)', () => {
    const html = inApp(<ProfileStatusCard />, [
      [
        keys.me(),
        me({
          status: 'hidden',
          completion: { percent: 100, done: 9, total: 9, items: [], optional: [] },
          hidden: { reason: 'choose_cover_photo', action: 'choose_cover_photo' },
          showActivation: false,
        }),
      ],
    ]);
    expect(html).toContain('Your profile is hidden');
    expect(html).toContain('Choose a photo');
    expect(html).not.toMatch(/report/i);
  });

  it('renders nothing for an active profile', () => {
    const html = inApp(<ProfileStatusCard />, [
      [
        keys.me(),
        me({
          status: 'active',
          completion: { percent: 100, done: 9, total: 9, items: [], optional: [] },
          hidden: null,
          showActivation: false,
        }),
      ],
    ]);
    expect(html).toBe('');
  });

  it('maps action codes to screens, unknown codes to the profile', () => {
    expect(actionRoute('add_photos')).toBe('/onboarding');
    expect(actionRoute('open_verification')).toBe('/verify-request');
    expect(actionRoute('something_new')).toBe('/profile');
    expect(actionRoute(null)).toBe('/profile');
  });

  it('shows "Who can see my profile" with the saved choice selected (D5)', () => {
    const html = inApp(<WhoCanSeeSetting />, [
      [
        DISCOVERY_SETTINGS_KEY,
        {
          collegeVisibility: 'my_college',
          collegeFilter: 'my_college',
          filterLocked: true,
        },
      ],
    ]);
    expect(html).toContain('Who can see my profile');
    expect(html).toContain('Only students from my college');
    expect(html.match(/aria-checked="true"/g)?.length).toBe(1);
    expect(html).toMatch(/aria-checked="true"[^>]*><span>Only students/);
  });
});
