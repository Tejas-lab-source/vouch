// @ts-check
import { keys } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ClubPageV1 } from '../src/pages/club/ClubPageV1.jsx';
import { ClubLogo } from '../src/widgets/club-post/PostCard.jsx';

const CLUB_ID = '01936f3e-8a4b-7c2d-9e1f-000000000001';
const UPLOAD_ID = '01936f3e-8a4b-7c2d-9e1f-0000000000c1';

/** @param {Record<string, unknown>} [page] */
const clubOf = (page = {}) => ({
  clubId: CLUB_ID,
  name: 'Robotics Club',
  category: 'tech',
  collegeName: 'Northfield',
  official: false,
  logo: null,
  about: 'We build robots.',
  followerCount: 12,
  following: true,
  page: {
    slug: 'robotics',
    status: 'active',
    verified: true,
    cover: null,
    recruiting: true,
    howToJoin: 'Come to Lab 2.',
    foundedYear: 2019,
    postCount: 3,
    notify: false,
    myRole: 'admin',
    faculty: null,
    pendingImages: { logo: false, cover: false },
    ...page,
  },
});

/**
 * Renders the club page with a fake client and photo io; `size` is the prepared image.
 * @param {any} club @param {{ width: number, height: number, sizeBytes?: number }} [size]
 */
function renderPage(club, size = { width: 1500, height: 500 }) {
  /** @type {{ id: string, input: any }[]} */
  const calls = [];
  /** The upload ids whose image was sent to the API. @type {string[]} */
  const puts = [];
  const client = {
    call: async (/** @type {any} */ endpoint, /** @type {any} */ input) => {
      calls.push({ id: endpoint.id, input });
      if (endpoint.id === 'createClubPageUpload') {
        return {
          uploadId: UPLOAD_ID,
          url: 'https://storage.example/put',
          method: 'PUT',
          headers: {},
          expiresAt: '2026-12-14T00:00:00Z',
        };
      }
      if (endpoint.id === 'uploadMediaContent') {
        // Upload fix (ADR 0146): the image goes to the API, not to the presigned URL.
        puts.push(input.params.id);
        return { uploadId: UPLOAD_ID, stored: true };
      }
      if (endpoint.id === 'confirmUpload') return { uploadId: UPLOAD_ID, status: 'processing' };
      if (endpoint.id === 'updateClubPage') {
        return { ...club, page: { ...club.page, pendingImages: { logo: false, cover: true } } };
      }
      if (endpoint.id === 'getMyClubAccess') {
        return { requests: [], grants: [], eligible: true, guidelinesVersion: '2026-12-draft' };
      }
      return {
        items: [],
        nextCursor: null,
        members: [],
        invites: [],
        maxMembers: 4,
        handover: null,
      };
    },
  };
  const photoIo = {
    prepare: async () => ({
      body: new Blob(['x']),
      contentType: 'image/jpeg',
      sizeBytes: size.sizeBytes ?? 1000,
      width: size.width,
      height: size.height,
    }),
  };
  const services = /** @type {any} */ ({
    client,
    photoIo,
    session: { accessToken: () => 'token', subscribe: () => () => {} },
    registry: createFeatureRegistry([]),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData([...keys.config(), true], { flags: { 'clubs.v1': true } });
  render(
    <QueryClientProvider client={queryClient}>
      <AppServicesProvider services={services}>
        <MemoryRouter>
          <ClubPageV1 club={club} />
        </MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Manage' }));
  return { calls, puts };
}

const pick = (/** @type {string} */ label) =>
  fireEvent.change(screen.getByLabelText(label), {
    target: { files: [new File(['x'], 'cover.jpg', { type: 'image/jpeg' })] },
  });

describe('club placeholder logo (Phase 26 follow-up)', () => {
  it('shows two initials on the category colour of the night theme', () => {
    const { container } = render(<ClubLogo club={{ name: 'Robotics Club', category: 'tech' }} />);
    const logo = /** @type {HTMLElement} */ (container.querySelector('.w-club__logo--initial'));
    expect(logo.textContent).toBe('RC');
    expect(logo.getAttribute('aria-hidden')).toBe('true');
    expect(logo.style.background).toBe('var(--color-celebrate-from)');
    expect(logo.style.color).toBe('var(--color-on-primary)');
  });

  it('a different category gets a different colour; a real logo replaces the placeholder', () => {
    const { container, rerender } = render(
      <ClubLogo club={{ name: 'Cricket', category: 'sports' }} />,
    );
    const placeholder = /** @type {HTMLElement} */ (container.querySelector('span'));
    expect(placeholder.textContent).toBe('CR');
    expect(placeholder.style.background).toBe('var(--color-accent)');
    rerender(
      <ClubLogo
        club={{ name: 'Cricket', category: 'sports', logo: { w400: 'https://cdn.example/l.webp' } }}
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/l.webp');
    expect(container.querySelector('.w-club__logo--initial')).toBeNull();
  });
});

describe('club logo and cover in Manage (Phase 26 follow-up)', () => {
  it('a club admin uploads a banner cover; it waits for the check', async () => {
    const { calls, puts } = renderPage(clubOf());
    expect(screen.getByRole('heading', { name: 'Logo and cover' })).toBeTruthy();
    pick('Choose a new cover');
    expect(
      await screen.findByText(/Waiting for the image check/, { selector: '[role=status]' }),
    ).toBeTruthy();
    const created = calls.find((c) => c.id === 'createClubPageUpload');
    expect(created?.input).toMatchObject({
      params: { id: CLUB_ID },
      body: { purpose: 'club_cover', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    });
    expect(puts).toEqual([UPLOAD_ID]);
    const saved = calls.find((c) => c.id === 'updateClubPage');
    expect(saved?.input.body).toEqual({ coverUploadId: UPLOAD_ID });
  });

  it('a cover that is not a wide banner is refused before uploading', async () => {
    const { calls } = renderPage(clubOf(), { width: 1080, height: 1080 });
    pick('Choose a new cover');
    expect((await screen.findByRole('alert')).textContent).toMatch(/wide banner/);
    expect(calls.some((c) => c.id === 'createClubPageUpload')).toBe(false);
  });

  it('a cover over 5 MB is refused before uploading', async () => {
    const { calls } = renderPage(clubOf(), {
      width: 1500,
      height: 500,
      sizeBytes: 5 * 1024 * 1024 + 1,
    });
    pick('Choose a new cover');
    expect((await screen.findByRole('alert')).textContent).toMatch(/up to 5 MB/);
    expect(calls.some((c) => c.id === 'createClubPageUpload')).toBe(false);
  });

  it('a logo may be any shape; the waiting notice shows from the page', async () => {
    const { calls } = renderPage(clubOf({ pendingImages: { logo: true, cover: false } }), {
      width: 600,
      height: 600,
    });
    expect(screen.getAllByText(/Waiting for the image check/).length).toBe(1);
    pick('Choose a new logo');
    await waitFor(() => expect(calls.some((c) => c.id === 'updateClubPage')).toBe(true));
    expect(calls.find((c) => c.id === 'createClubPageUpload')?.input.body.purpose).toBe(
      'club_logo',
    );
    expect(calls.find((c) => c.id === 'updateClubPage')?.input.body).toEqual({
      logoUploadId: UPLOAD_ID,
    });
  });

  it('removing the cover saves null', async () => {
    const { calls } = renderPage(
      clubOf({
        cover: { w400: 'https://cdn.example/c4.webp', w1080: 'https://cdn.example/c.webp' },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove the cover' }));
    await waitFor(() => expect(calls.some((c) => c.id === 'updateClubPage')).toBe(true));
    expect(calls.find((c) => c.id === 'updateClubPage')?.input.body).toEqual({
      coverUploadId: null,
    });
  });
});
