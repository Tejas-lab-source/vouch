// @ts-check
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AppServicesProvider,
  createFeatureRegistry,
  DISCOVERY_SETTINGS_KEY,
  STUDENT_STATUS_KEY,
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
    Input: (/** @type {any} */ { label }) => React.createElement('label', null, label),
    OtpInput: (/** @type {any} */ { label }) => React.createElement('label', null, label),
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
const { StudentOnly } = await import('../src/features/profile-status/ProfileStatus.jsx');
const { FaceAccountsNotice, VerifiedOnlySetting } =
  await import('../src/features/college-privacy/VerifiedOnlySetting.jsx');
const { FaceSignup } = await import('../src/features/auth/FaceSignup.jsx');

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
        services={
          /** @type {any} */ ({ client: {}, auth: {}, registry: createFeatureRegistry([]) })
        }
      >
        {children}
      </AppServicesProvider>
    </QueryClientProvider>,
  );
};

const face = { studentVerified: false, verificationMethod: 'face', action: 'upload_student_id' };
const student = { studentVerified: true, verificationMethod: 'college_email', action: null };

describe('Phase 30 on mobile', () => {
  it('starts the phone + face sign-up with the short notice, before any phone field', () => {
    const html = inApp(<FaceSignup onBack={() => {}} />);
    expect(html).toContain('Before you start');
    expect(html).toContain('I understand, continue');
    expect(html).not.toContain('Mobile number');
  });

  it('locks students-only screens for a face-verified account', () => {
    const html = inApp(
      <StudentOnly>
        <p>clubs here</p>
      </StudentOnly>,
      [[STUDENT_STATUS_KEY, face]],
    );
    expect(html).toContain('Upload student ID');
    expect(html).not.toContain('clubs here');
  });

  it('leaves students-only screens open for a verified student', () => {
    const html = inApp(
      <StudentOnly>
        <p>clubs here</p>
      </StudentOnly>,
      [[STUDENT_STATUS_KEY, student]],
    );
    expect(html).toContain('clubs here');
  });

  it('shows "Face verified" and no college chip on a face-verified card', () => {
    const html = inApp(
      <ProfileCard
        card={
          /** @type {any} */ ({
            userId: 'u1',
            name: 'Asha',
            age: 21,
            gender: 0,
            collegeName: 'Face verified',
            verification: 'face',
            bio: null,
            photos: [],
            sections: [],
            visiting: true,
          })
        }
      />,
    );
    expect(html).toContain('Face verified');
    expect(html).not.toContain('College verified');
    expect(html).not.toContain('Visiting from');
  });

  it('shows the one-time notice only while it is due', () => {
    const due = inApp(<FaceAccountsNotice />, [
      [DISCOVERY_SETTINGS_KEY, { faceNoticeDue: true, verifiedStudentsOnly: false }],
    ]);
    expect(due).toContain('Some members are face verified');
    expect(due).toContain('Verified students only');
    const seen = inApp(<FaceAccountsNotice />, [
      [DISCOVERY_SETTINGS_KEY, { faceNoticeDue: false, verifiedStudentsOnly: false }],
    ]);
    expect(seen).toBe('');
  });

  it('offers the verified-only switch to verified students only', () => {
    const settings = { verifiedStudentsOnly: false };
    expect(
      inApp(<VerifiedOnlySetting />, [
        [DISCOVERY_SETTINGS_KEY, settings],
        [STUDENT_STATUS_KEY, student],
      ]),
    ).toContain('Only show verified students');
    expect(
      inApp(<VerifiedOnlySetting />, [
        [DISCOVERY_SETTINGS_KEY, settings],
        [STUDENT_STATUS_KEY, face],
      ]),
    ).toBe('');
  });
});

describe('Phase 31 on mobile: face sign-up without the phone step (ADR 0144)', () => {
  /** @param {boolean} phoneRequired */
  const configSeed = (phoneRequired) =>
    /** @type {Array<[readonly unknown[], unknown]>} */ ([
      [
        ['vouch', 'config', false],
        {
          privacyNoticeVersion: '2026-12-draft-4',
          colleges: [],
          flags: { 'auth.face_signup.v1': true },
          faceSignup: { phoneRequired },
        },
      ],
    ]);

  it('the notice leads to the email and says nothing about a phone or an SMS code', () => {
    const html = inApp(<FaceSignup onBack={() => {}} />, configSeed(false));
    expect(html).toContain('Before you start');
    expect(html).toContain('any email, a photo of your face and a short live check');
    expect(html).toContain('I understand, continue');
    expect(html).not.toMatch(/phone|SMS/i);
  });

  it('with the phone step required, the notice is the Phase 30 one', () => {
    const html = inApp(<FaceSignup onBack={() => {}} />, configSeed(true));
    expect(html).toContain('your phone, any email');
    expect(html).not.toContain('Mobile number');
  });
});
