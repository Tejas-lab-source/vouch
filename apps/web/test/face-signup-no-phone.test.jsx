// @ts-check
import { ApiError } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { FaceSignup } from '../src/features/auth/FaceSignup.jsx';

/**
 * @param {import('react').ReactNode} children
 * @param {{ config: () => any, auth?: any }} options
 */
function wrap(children, { config, auth = {} }) {
  const call = vi.fn(async (/** @type {{ id: string }} */ endpoint) =>
    endpoint.id === 'getConfig' ? config() : {},
  );
  const services = /** @type {any} */ ({
    client: { call },
    auth,
    registry: createFeatureRegistry([]),
    session: { subscribe: () => () => {}, accessToken: () => null },
  });
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
  return { call, view };
}

const COLLEGE = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70';
/** @param {boolean} phoneRequired */
const configWith = (phoneRequired) => ({
  privacyNoticeVersion: '2026-12-draft-4',
  colleges: [{ id: COLLEGE, name: 'Northfield Institute' }],
  flags: { 'auth.face_signup.v1': true },
  faceSignup: { phoneRequired },
});
const noPhoneFace = { ticket: null, deviceId: 'device-1', expiresAt: null, phone: null };

/** Presses "I understand, continue" once the config has loaded (Phase 31: it waits for it). */
async function continueNotice() {
  const button = /** @type {HTMLButtonElement} */ (
    await screen.findByRole('button', { name: 'I understand, continue' })
  );
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

describe('face sign-up without the phone step on the web (Phase 31)', () => {
  it('goes from the notice straight to the email, with 4 steps and no word about a phone', async () => {
    const auth = {
      startFaceWithoutPhone: vi.fn(async () => ({ step: 'faceEmail', face: noPhoneFace })),
      requestPhoneCode: vi.fn(),
    };
    const { view } = wrap(<FaceSignup onBack={() => {}} />, {
      config: () => configWith(false),
      auth,
    });
    expect(await screen.findByText(/college email: any email, a photo of your face/)).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/phone|SMS/i);
    await continueNotice();
    expect(await screen.findByLabelText('Personal email')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 4 · Email/)).toBeTruthy();
    expect(screen.queryByLabelText('Mobile number')).toBeNull();
    expect(view.container.textContent).not.toMatch(/phone|SMS/i);
    expect(auth.startFaceWithoutPhone).toHaveBeenCalledTimes(1);
    expect(auth.requestPhoneCode).not.toHaveBeenCalled();
  });

  it('sends the details without a ticket, at step 2 of 4', async () => {
    const auth = {
      startFaceWithoutPhone: vi.fn(async () => ({ step: 'faceEmail', face: noPhoneFace })),
      requestCode: vi.fn(async () => ({
        step: 'codeSent',
        email: 'me@mail.example',
        face: noPhoneFace,
      })),
      verify: /** @type {import('vitest').Mock<(input: any) => Promise<any>>} */ (vi.fn()),
    };
    auth.verify
      .mockResolvedValueOnce({
        step: 'needsDetails',
        email: 'me@mail.example',
        code: '111111',
        face: noPhoneFace,
      })
      .mockResolvedValueOnce({ step: 'signedIn' });
    wrap(<FaceSignup onBack={() => {}} />, { config: () => configWith(false), auth });
    await continueNotice();
    fireEvent.change(await screen.findByLabelText('Personal email'), {
      target: { value: 'me@mail.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(auth.requestCode.mock.calls.at(-1)).toEqual(['me@mail.example', { face: noPhoneFace }]);
    fireEvent.change(await screen.findByLabelText('Six-digit code'), {
      target: { value: '111111' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Asha' } });
    expect(screen.getByText(/Step 2 of 4 · Details/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '2004-01-01' } });
    fireEvent.change(screen.getByLabelText('Your college'), { target: { value: COLLEGE } });
    fireEvent.click(screen.getByRole('checkbox', { name: /privacy notice/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /live face check/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    await waitFor(() => expect(auth.verify).toHaveBeenCalledTimes(2));
    expect(auth.verify.mock.calls.at(-1)?.[0]).toMatchObject({
      face: { ticket: null, phone: null },
      signup: { biometricConsent: true, collegeId: COLLEGE },
    });
  });

  it('turned on mid-sign-up: explains, then asks for the phone', async () => {
    let phoneRequired = false;
    const auth = {
      startFaceWithoutPhone: vi.fn(async () => ({ step: 'faceEmail', face: noPhoneFace })),
      requestCode: vi.fn(async () => ({
        step: 'codeSent',
        email: 'me@mail.example',
        face: noPhoneFace,
      })),
      verify: vi.fn(async () => {
        phoneRequired = true;
        throw new ApiError({ code: 'SIGNUP_TICKET_INVALID', message: 'x', status: 400 });
      }),
    };
    wrap(<FaceSignup onBack={() => {}} />, { config: () => configWith(phoneRequired), auth });
    await continueNotice();
    fireEvent.change(await screen.findByLabelText('Personal email'), {
      target: { value: 'me@mail.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('Six-digit code'), {
      target: { value: '111111' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByLabelText('Mobile number')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 5 · Phone/)).toBeTruthy();
    expect(screen.getByText(/Sign-up now starts with a phone check/)).toBeTruthy();
  });

  it('turned off mid-sign-up: a refused phone code carries on from the email', async () => {
    let phoneRequired = true;
    const auth = {
      requestPhoneCode: vi.fn(async (/** @type {string} */ phone) => ({
        step: 'phoneCodeSent',
        phone,
      })),
      verifyPhoneCode: vi.fn(async () => {
        phoneRequired = false;
        throw new ApiError({ code: 'FEATURE_DISABLED', message: 'x', status: 403 });
      }),
      startFaceWithoutPhone: vi.fn(async () => ({ step: 'faceEmail', face: noPhoneFace })),
    };
    wrap(<FaceSignup onBack={() => {}} />, { config: () => configWith(phoneRequired), auth });
    await continueNotice();
    fireEvent.change(await screen.findByLabelText('Mobile number'), {
      target: { value: '9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(await screen.findByLabelText('Code from the SMS'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByLabelText('Personal email')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 4 · Email/)).toBeTruthy();
    expect(auth.startFaceWithoutPhone).toHaveBeenCalledTimes(1);
  });

  it('with the phone step required, it starts at the phone, as in Phase 30', async () => {
    const auth = { startFaceWithoutPhone: vi.fn() };
    wrap(<FaceSignup onBack={() => {}} />, { config: () => configWith(true), auth });
    await continueNotice();
    expect(await screen.findByLabelText('Mobile number')).toBeTruthy();
    expect(screen.getByText(/Step 1 of 5 · Phone/)).toBeTruthy();
    expect(auth.startFaceWithoutPhone).not.toHaveBeenCalled();
  });
});
