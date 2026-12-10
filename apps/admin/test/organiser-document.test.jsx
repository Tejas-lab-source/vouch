// @ts-check
import { createApiClient } from '@vouch/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrganiserDocument } from '../src/features/organiser-document/OrganiserDocument.jsx';

const APP = '01936f3e-8a4b-7c2d-9e1f-0000000000a1';

/** @param {Record<string, unknown>} row */
function setup(row) {
  /** @type {string[]} */
  const calls = [];
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url) => {
      calls.push(new URL(url).pathname);
      return new Response(
        JSON.stringify({ document: { contentType: 'image/png', base64: 'iVBORw0KGgo=' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
  );
  const client = createApiClient({
    baseUrl: 'http://admin',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 't', refresh: () => Promise.reject(new Error('no')) },
  });
  render(<OrganiserDocument client={client} row={row} />);
  return { calls };
}

describe('organiser document (Phase 23 follow-up)', () => {
  it('shows nothing when the application has no document', () => {
    const { calls } = setup({ applicationId: APP, organisation: null });
    expect(screen.queryByRole('button')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('fetches only when asked (the view is logged), then shows it from memory', async () => {
    const { calls } = setup({
      applicationId: APP,
      organisation: { name: 'Pune Treks', hasDocument: true },
    });
    expect(screen.getByText('Each image you open is logged.')).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Show the organiser document (logged)' }));
    const img = /** @type {HTMLImageElement} */ (
      await screen.findByRole('img', { name: 'Organiser document' })
    );
    expect(img.src).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(calls).toEqual([`/v1/admin/events/host-applications/${APP}/document`]);
  });
});
