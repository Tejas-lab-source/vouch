// @ts-check
import { createApiClient } from '@vouch/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FaceSignupStatus } from '../src/features/face-signup-status/FaceSignupStatus.jsx';
import { UserLookup } from '../src/features/user-lookup/UserLookup.jsx';

/** @param {unknown} reply */
function setup(reply) {
  const fetch = /** @type {any} */ (
    async () =>
      new Response(JSON.stringify(reply), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
  );
  const client = createApiClient({
    baseUrl: 'http://admin',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 't', refresh: () => Promise.reject(new Error('no')) },
  });
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <FaceSignupStatus client={client} />
    </QueryClientProvider>,
  );
}

describe('face sign-up status (Phase 30, A1)', () => {
  it('says why phone + face sign-up is not available, naming every block', async () => {
    setup({
      available: false,
      blocks: ['flag_off', 'sms_off', 'app_version'],
      minAppVersion: '1.0.0',
    });
    const status = await screen.findByRole('status', { name: 'Face sign-up' });
    expect(status.textContent).toContain('not available');
    expect(status.textContent).toContain('The auth.face_signup.v1 flag is off.');
    expect(status.textContent).toContain('SMS is off (SMS_PROVIDER).');
    expect(status.textContent).toContain('The minimum app version (1.0.0) is below 1.1.0');
    expect(status.textContent).not.toContain('FACE_PROVIDER');
  });

  it('says when it is available', async () => {
    setup({ available: true, blocks: [], minAppVersion: '1.1.0' });
    const status = await screen.findByRole('status', { name: 'Face sign-up' });
    expect(status.textContent).toContain('Face sign-up: available');
    expect(status.querySelector('li')).toBeNull();
  });
});

describe('face sign-up without the phone step (Phase 31, ADR 0144)', () => {
  it('says the phone step is off and that no SMS is needed', async () => {
    setup({ available: true, phoneRequired: false, blocks: [], minAppVersion: '1.1.0' });
    const status = await screen.findByRole('status', { name: 'Face sign-up' });
    expect(status.textContent).toContain('Face sign-up: available');
    expect(status.textContent).toContain('Phone step: off');
    expect(status.textContent).toContain('FACE_SIGNUP_PHONE_REQUIRED=false');
  });

  it('says the phone step is required (also when an older server leaves it out)', async () => {
    setup({ available: false, blocks: ['sms_off'], minAppVersion: '1.1.0' });
    const status = await screen.findByRole('status', { name: 'Face sign-up' });
    expect(status.textContent).toContain('Phone step: required');
    expect(status.textContent).toContain('SMS is off (SMS_PROVIDER).');
  });

  it.each([
    [false, 'Phone not verified'],
    [true, 'Phone verified'],
  ])('the user view shows phoneVerified %s as "%s"', async (phoneVerified, text) => {
    const client = /** @type {any} */ ({
      call: async () => ({
        userId: 'u_abcdefghijklmnop',
        collegeName: 'Northfield Institute',
        status: 'pending_review',
        verificationMethod: 'face',
        phoneVerified,
      }),
    });
    render(<UserLookup client={client} role="moderator" />);
    fireEvent.change(screen.getByLabelText('Public user id'), {
      target: { value: 'u_abcdefghijklmnop' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
});
