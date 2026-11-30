// @ts-check
import { AppServicesProvider } from '@vouch/features-core';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServices } from '../src/app/services.js';
import { CardSafetyActions } from '../src/features/card-safety/CardSafetyActions.jsx';

const CONVERSATION = '01936f3e-8a4b-7c2d-9e1f-000000000011';

/** A backend that answers the conversation download (and records every request). */
function backend() {
  /** @type {string[]} */
  const paths = [];
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url) => {
      const path = new URL(url).pathname;
      paths.push(path);
      if (path === `/v1/me/conversations/${CONVERSATION}/export`) {
        return new Response(
          JSON.stringify({
            conversationId: CONVERSATION,
            exportedAt: '2026-11-30T10:00:00.000Z',
            otherName: 'Kabir',
            messages: [
              { seq: 1, from: 'them', body: 'pay or else', createdAt: '2026-11-30T09:00:00.000Z' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }
  );
  return { fetch, paths };
}

/** @param {any} fetch */
function renderChatMenu(fetch) {
  const services = createServices({ fetch, baseUrl: 'http://localhost' });
  render(
    <AppServicesProvider services={services}>
      <QueryClientProvider client={services.queryClient}>
        <CardSafetyActions
          user={{ userId: 'u_kabir000000000000000', name: 'Kabir' }}
          context="chat"
          conversationId={CONVERSATION}
        />
      </QueryClientProvider>
    </AppServicesProvider>,
  );
}

describe('saving evidence: "Download this chat" (owner, decision 30)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is in the chat menu before any report, and downloads the chat as a file', async () => {
    const { fetch, paths } = backend();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }),
    );
    renderChatMenu(fetch);
    fireEvent.click(screen.getByRole('button', { name: 'Download this chat' }));
    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'The chat has been downloaded.',
    );
    expect(paths).toContain(`/v1/me/conversations/${CONVERSATION}/export`);
    // No report was filed to get it.
    expect(paths.some((p) => p.startsWith('/v1/reports'))).toBe(false);
  });

  it('is also in the report dialog', async () => {
    const { fetch } = backend();
    renderChatMenu(fetch);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Download this chat' })).toBeTruthy(),
    );
  });
});
