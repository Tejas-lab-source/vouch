// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { keys } from '@vouch/api-client';
import { useMyProfile, useUpdateProfile } from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

/**
 * Phase 33, Stage 8 (found by the slow-network journey): a profile fetch that was answered before
 * a save but arrives after it used to put the old answers back, so the onboarding step showed as
 * not done and its choices came back empty. The save now cancels it first.
 */
describe('saving the profile while an older fetch is in flight', () => {
  it('keeps the saved answers', async () => {
    const OLD = { interestedIn: [], lookingFor: null };
    const NEW = { interestedIn: [1], lookingFor: 'long_term' };
    /** @type {() => void} */
    let releaseGet = () => {};
    let slow = false;
    const api = fakeApi({
      'GET /v1/me/profile': async () => {
        if (slow) await new Promise((resolve) => (releaseGet = () => resolve(undefined)));
        return [200, OLD];
      },
      'PATCH /v1/me/profile': async () => {
        setTimeout(() => releaseGet(), 5);
        return [200, NEW];
      },
    });
    const { Wrapper, queryClient } =
      /** @type {{ Wrapper: any, queryClient: import('@tanstack/react-query').QueryClient }} */ (
        /** @type {any} */ (wrapper(api))
      );
    const { result } = renderHook(() => ({ me: useMyProfile(), update: useUpdateProfile() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.me.data).toEqual(OLD));
    // A refetch starts (as after a socket event) and is answered late, with the old profile.
    slow = true;
    void queryClient.invalidateQueries({ queryKey: keys.me() });
    await act(async () => {
      await result.current.update.mutateAsync(/** @type {any} */ (NEW));
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(result.current.me.data).toEqual(NEW);
  });
});
