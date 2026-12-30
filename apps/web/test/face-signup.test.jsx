// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { HomeTab, StudentOnly } from '../src/app/HomeTab.jsx';
import {
  FaceAccountsNotice,
  VerifiedOnlySetting,
} from '../src/features/college-privacy/VerifiedOnlySetting.jsx';
import { FaceSignup } from '../src/features/auth/FaceSignup.jsx';
import { FaceCheck } from '../src/features/face-check/FaceCheck.jsx';
import { ProfileCard } from '../src/entities/profile-card/ProfileCard.jsx';

/**
 * @param {import('react').ReactNode} children
 * @param {{ calls?: Record<string, (input: any) => any>, auth?: any }} [options]
 */
function wrap(children, { calls = {}, auth = {} } = {}) {
  const call = vi.fn(async (/** @type {{ id: string }} */ endpoint, /** @type {any} */ input) => {
    const handler = new Map(Object.entries(calls)).get(endpoint.id);
    return handler ? handler(input) : {};
  });
  const services = /** @type {any} */ ({
    client: { call },
    auth,
    registry: createFeatureRegistry([]),
    session: { subscribe: () => () => {}, accessToken: () => null },
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
  return { call };
}

const LABEL_EMAIL_CODE = 'Six-digit code';

const config = {
  privacyNoticeVersion: '2026-12-draft-4',
  colleges: [{ id: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70', name: 'Northfield Institute' }],
  flags: { 'auth.face_signup.v1': true },
};

/** Presses "I understand, continue" once the config has loaded (Phase 31: it waits for it). */
async function continueNotice() {
  const button = /** @type {HTMLButtonElement} */ (
    await screen.findByRole('button', { name: 'I understand, continue' })
  );
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

describe('phone + face sign-up on the web (Phase 30)', () => {
  it('shows the short notice before asking for the phone', async () => {
    wrap(<FaceSignup onBack={() => {}} />, { calls: { getConfig: () => config } });
    expect(screen.getByRole('heading', { name: 'Before you start' })).toBeTruthy();
    expect(screen.queryByLabelText('Mobile number')).toBeNull();
    await continueNotice();
    expect(screen.getByLabelText('Mobile number')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 5/)).toBeTruthy();
  });

  it('checks the number, sends the code, counts down the resend and lets the number be changed', async () => {
    const auth = {
      requestPhoneCode: vi.fn(async (/** @type {string} */ phone) => ({
        step: 'phoneCodeSent',
        phone,
      })),
    };
    wrap(<FaceSignup onBack={() => {}} />, { calls: { getConfig: () => config }, auth });
    await continueNotice();
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('Enter a 10-digit Indian mobile number.')).toBeTruthy();
    expect(auth.requestPhoneCode).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '98765 43210' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(auth.requestPhoneCode).toHaveBeenCalledWith('+919876543210'));
    // The number is masked on screen.
    expect(await screen.findByText(/\+91 ••••• •3210/)).toBeTruthy();
    const resend = screen.getByRole('button', { name: /Send a new code in \d+s/ });
    expect(/** @type {HTMLButtonElement} */ (resend).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Change number' }));
    expect(/** @type {HTMLInputElement} */ (screen.getByLabelText('Mobile number')).disabled).toBe(
      false,
    );
  });

  it('asks for the separate biometric consent and never sends without it', async () => {
    const face = { ticket: 't', deviceId: 'd', expiresAt: 'x', phone: '+91 ••••• •3210' };
    const auth = {
      requestPhoneCode: vi.fn(),
      verifyPhoneCode: vi.fn(),
      requestCode: vi.fn(),
      verify: /** @type {import('vitest').Mock<(input: any) => Promise<any>>} */ (
        vi.fn(async () => ({ step: 'signedIn' }))
      ),
    };
    // Jump straight to the details step through the flow's own transitions.
    auth.requestPhoneCode.mockResolvedValue({ step: 'phoneCodeSent', phone: '+919876543210' });
    auth.verifyPhoneCode.mockResolvedValue({ step: 'faceEmail', face });
    auth.requestCode.mockResolvedValue({ step: 'codeSent', email: 'me@mail.example', face });
    auth.verify.mockResolvedValueOnce({
      step: 'needsDetails',
      email: 'me@mail.example',
      code: '111111',
      face,
    });
    wrap(<FaceSignup onBack={() => {}} />, { calls: { getConfig: () => config }, auth });
    await continueNotice();
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    /** @param {string} label */
    const otp = async (label) => {
      fireEvent.change(await screen.findByLabelText(label), { target: { value: '123456' } });
    };
    await otp('Code from the SMS');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('Personal email'), {
      target: { value: 'me@mail.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await otp(LABEL_EMAIL_CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '2004-01-01' } });
    fireEvent.change(screen.getByLabelText('Your college'), {
      target: { value: config.colleges[0]?.id },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /privacy notice/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByText('Agree to the live face check to continue.')).toBeTruthy();
    expect(auth.verify).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('checkbox', { name: /live face check/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    await waitFor(() => expect(auth.verify).toHaveBeenCalledTimes(2));
    expect(auth.verify.mock.calls.at(-1)?.[0]).toMatchObject({
      face,
      signup: { firstName: 'Asha', biometricConsent: true, collegeId: config.colleges[0]?.id },
    });
  });
});

describe('face accounts in the app (Phase 30)', () => {
  it('locks students-only tabs and pages with "Upload student ID"', async () => {
    const locked = {
      studentVerified: false,
      verificationMethod: 'face',
      action: 'upload_student_id',
    };
    wrap(
      <>
        <HomeTab item={{ id: 'radar', component: () => <p>radar here</p> }} />
        <StudentOnly>
          <p>college hub here</p>
        </StudentOnly>
      </>,
      { calls: { getStudentStatus: () => locked, getConfig: () => ({ flags: {} }) } },
    );
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Upload student ID' }).length).toBe(2),
    );
    expect(screen.queryByText('radar here')).toBeNull();
    expect(screen.queryByText('college hub here')).toBeNull();
  });

  it('leaves verified students and shared tabs alone', async () => {
    const ok = { studentVerified: true, verificationMethod: 'college_email', action: null };
    wrap(
      <>
        <HomeTab item={{ id: 'radar', component: () => <p>radar here</p> }} />
        <HomeTab item={{ id: 'matches', component: () => <p>matches here</p> }} />
      </>,
      { calls: { getStudentStatus: () => ok, getConfig: () => ({ flags: {} }) } },
    );
    expect(await screen.findByText('radar here')).toBeTruthy();
    expect(screen.getByText('matches here')).toBeTruthy();
  });

  it('cards say "Face verified" and show no college chip', () => {
    wrap(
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
            photos: [{ w400: 'https://cdn/a-400', w1080: 'https://cdn/a-1080' }],
            sections: [],
          })
        }
      />,
    );
    expect(screen.getAllByText('Face verified').length).toBeGreaterThan(0);
    expect(screen.queryByText('College verified')).toBeNull();
    expect(screen.queryByText('ID verified')).toBeNull();
  });

  it('shows the one-time notice; either choice marks it seen', async () => {
    const settings = { faceNoticeDue: true, verifiedStudentsOnly: false };
    const { call } = wrap(<FaceAccountsNotice />, {
      calls: { getDiscoverySettings: () => settings, putDiscoverySettings: () => settings },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Verified students only' }));
    await waitFor(() =>
      expect(
        call.mock.calls.some(
          ([e, input]) =>
            e.id === 'putDiscoverySettings' &&
            input?.body?.faceNoticeSeen === true &&
            input.body.verifiedStudentsOnly === true,
        ),
      ).toBe(true),
    );
  });

  it('offers the verified-only switch to verified students, off by default', async () => {
    wrap(<VerifiedOnlySetting />, {
      calls: {
        getDiscoverySettings: () => ({ verifiedStudentsOnly: false }),
        getStudentStatus: () => ({
          studentVerified: true,
          verificationMethod: 'college_email',
          action: null,
        }),
      },
    });
    const toggle = await screen.findByRole('switch', { name: 'Only show verified students' });
    expect(/** @type {HTMLInputElement} */ (toggle).checked).toBe(false);
  });
});

describe('the live check on the web (Phase 30)', () => {
  it('offers "Continue on your phone" with a one-time link', async () => {
    const phoneLink = vi.fn(async () => ({
      url: 'https://vouch.example/verify/face#t=x',
      expiresAt: 'x',
    }));
    wrap(<FaceCheck start={vi.fn()} finish={vi.fn()} onPassed={() => {}} phoneLink={phoneLink} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue on your phone' }));
    expect(await screen.findByRole('link', { name: /vouch.example/ })).toBeTruthy();
  });

  it('shows no development buttons unless the server reports the development provider', async () => {
    // Phase 32: the check first asks whether the browser has a camera API (jsdom has none).
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => ({}) },
    });
    const start = vi.fn(async () => ({
      faceCheckId: 'f',
      sessionId: 's',
      provider: 'rekognition',
      credentials: {},
    }));
    wrap(<FaceCheck start={/** @type {any} */ (start)} finish={vi.fn()} onPassed={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Start/ }));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(screen.queryByText(/simulate|pretend/i)).toBeNull();
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  it('tells a browser without a camera API before any check is started (Phase 32)', async () => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    const start = vi.fn();
    wrap(<FaceCheck start={start} finish={vi.fn()} onPassed={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Start/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Chrome, Safari or Firefox/);
    expect(start).not.toHaveBeenCalled();
  });
});

describe('the verify screen after a face sign-up (Phase 32 walkthrough)', () => {
  // The page and its imports are compiled once here, with time for a slow CI machine; the tests
  // below then measure only what the page does (the first one timed out in CI compiling it).
  beforeAll(async () => {
    await import('../src/pages/verify/VerifyPage.jsx');
  }, 60_000);

  /** @param {Record<string, unknown>} status */
  const status = (status) => ({
    getVerificationStatus: () => ({
      phoneVerified: false,
      referencePhoto: true,
      faceCheck: 'passed',
      idCard: 'none',
      ...status,
    }),
  });

  it('a held sign-up is told a person will look, never "your ID", with a way to ask and sign out', async () => {
    const { VerifyPage } = await import('../src/pages/verify/VerifyPage.jsx');
    wrap(<VerifyPage />, { calls: status({ accountCheck: 'checking' }) });
    const held = await screen.findByText(/A person at Vouch needs to look at your sign-up/);
    expect(held).toBeTruthy();
    expect(screen.queryByText(/checking your ID/)).toBeNull();
    expect(screen.getByRole('link', { name: /Questions\? Write to/ }).getAttribute('href')).toMatch(
      /^mailto:/,
    );
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('a passed check shows a loading state while the account is set up', async () => {
    const { VerifyPage } = await import('../src/pages/verify/VerifyPage.jsx');
    wrap(<VerifyPage />, { calls: status({ accountCheck: 'none' }) });
    expect(await screen.findByText(/Setting up your account/)).toBeTruthy();
    expect(screen.queryByText(/checking your ID/)).toBeNull();
  });

  it('names the step after its count ("Step 3 of 4 · Photo")', async () => {
    const { VerifyPage } = await import('../src/pages/verify/VerifyPage.jsx');
    wrap(<VerifyPage />, {
      calls: status({ accountCheck: 'none', referencePhoto: false, faceCheck: 'none' }),
    });
    expect(await screen.findByText('Step 3 of 4 · Photo')).toBeTruthy();
  });

  it('hides "Continue on your phone" on a phone-sized touch screen', () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = /** @type {any} */ (() => ({ matches: true }));
    try {
      wrap(<FaceCheck start={vi.fn()} finish={vi.fn()} onPassed={() => {}} phoneLink={vi.fn()} />);
      expect(screen.queryByRole('button', { name: 'Continue on your phone' })).toBeNull();
    } finally {
      globalThis.matchMedia = original;
    }
  });
});
