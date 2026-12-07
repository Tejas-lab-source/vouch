// @ts-check
import { AppServicesProvider, createFeatureRegistry, lockTeaser } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ModeChoice } from '../src/features/profile-privacy/ProfilePrivacy.jsx';
import { ProfileCard } from '../src/entities/profile-card/ProfileCard.jsx';

/** @param {import('react').ReactNode} children */
function wrap(children) {
  const services = /** @type {any} */ ({
    client: { call: async () => ({}) },
    registry: createFeatureRegistry([]),
    session: { subscribe: () => () => {}, accessToken: () => null },
  });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

const card = {
  userId: 'u1',
  name: 'Asha',
  age: 21,
  gender: 0,
  collegeName: 'IIT Delhi',
  bio: null,
  photos: [{ w400: 'https://cdn/a-400', w1080: 'https://cdn/a-1080' }],
  sections: [],
};

describe('privacy choice (Phase 20)', () => {
  it('preselects nothing before the person has chosen', () => {
    wrap(<ModeChoice value={null} onChoose={() => {}} privateAvailable unavailableReason={null} />);
    for (const radio of screen.getAllByRole('radio'))
      expect(/** @type {any} */ (radio).checked).toBe(false);
  });

  it('chooses with a click and reports the mode', () => {
    const onChoose = vi.fn();
    wrap(<ModeChoice value={null} onChoose={onChoose} privateAvailable unavailableReason={null} />);
    fireEvent.click(screen.getByRole('radio', { name: /Private/ }));
    expect(onChoose).toHaveBeenCalledWith('private');
  });

  it('offers a button to the face verification flow and a way back, only for a missing face check', () => {
    wrap(
      <ModeChoice
        value="public"
        onChoose={() => {}}
        privateAvailable={false}
        unavailableReason="no_face_verification"
      />,
    );
    const link = screen.getByRole('link', { name: 'Verify your face to go Private' });
    expect(link.getAttribute('href')).toBe('/verify?returnTo=%2F');
  });

  it('shows no verify button for other reasons', () => {
    wrap(
      <ModeChoice
        value="public"
        onChoose={() => {}}
        privateAvailable={false}
        unavailableReason="no_photo"
      />,
    );
    expect(screen.queryByRole('link', { name: /Verify your face/ })).toBeNull();
  });

  it('disables Private and explains how to fix it', () => {
    wrap(
      <ModeChoice
        value="public"
        onChoose={() => {}}
        privateAvailable={false}
        unavailableReason="no_matching_photo"
      />,
    );
    expect(/** @type {any} */ (screen.getByRole('radio', { name: /Private/ })).disabled).toBe(true);
    expect(screen.getByText(/None of your photos match your verified face/)).toBeTruthy();
  });
});

describe('preview card (Phase 20)', () => {
  it('shows the lock teaser with the hidden photo count', () => {
    wrap(
      <ProfileCard
        card={
          /** @type {any} */ ({ ...card, view: 'preview', lockedPhotos: 2, lockedDetails: true })
        }
      />,
    );
    expect(screen.getByRole('note').textContent).toBe(
      '🔒 2 more photos and details unlock when you match',
    );
  });

  it('shows no teaser on a full or public card', () => {
    wrap(<ProfileCard card={/** @type {any} */ (card)} />);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('teaser wording never names a hidden field', () => {
    expect(lockTeaser({ view: 'preview', lockedPhotos: 0, lockedDetails: true })?.key).toBe(
      'card.locked.details',
    );
    expect(lockTeaser({ view: 'full', lockedPhotos: 3 })).toBeNull();
  });
});
