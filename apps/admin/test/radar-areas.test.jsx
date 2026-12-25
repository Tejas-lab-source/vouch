// @ts-check
import { createApiClient } from '@vouch/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseCells, RadarAreas } from '../src/features/radar-areas/RadarAreas.jsx';

const CLUSTER = '01936f3e-8a4b-7c2d-9e1f-0000000000c1';
const AREA = {
  id: '01936f3e-8a4b-7c2d-9e1f-0000000000a1',
  clusterId: CLUSTER,
  name: 'Library',
  cells: ['tdr1y7c', 'tdr1y7f'],
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z',
};

function setup() {
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method: init.method, path, body });
      const payload =
        init.method === 'PUT'
          ? { ...AREA, ...body, id: path.split('/').at(-1) }
          : init.method === 'DELETE'
            ? { removed: true }
            : { items: [AREA] };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  const client = createApiClient({
    baseUrl: 'http://admin',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 't', refresh: () => Promise.reject(new Error('no')) },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RadarAreas client={client} />
    </QueryClientProvider>,
  );
  return { calls };
}

describe('Radar campus areas (Phase 29F, ADR 0135)', () => {
  it('reads cells one per line or separated by commas, and flags anything that is not a cell', () => {
    expect(parseCells('tdr1y7c\ntdr1y7f, tdr1y7c')).toEqual({
      cells: ['tdr1y7c', 'tdr1y7f'],
      bad: [],
    });
    expect(parseCells('tdr1y7c abc tdr1ya').bad).toEqual(['abc', 'tdr1ya']);
  });

  it('lists the areas and saves a new one with the cluster, the name and the cells', async () => {
    const { calls } = setup();
    expect(await screen.findByText('Library')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Campus cluster id'), { target: { value: CLUSTER } });
    fireEvent.change(screen.getByLabelText('Area name'), { target: { value: ' Canteen ' } });
    const add = screen.getByRole('button', { name: 'Add area' });
    fireEvent.change(screen.getByLabelText(/Geohash cells/), { target: { value: 'tdr1y7d a' } });
    expect(screen.getByRole('alert').textContent).toContain('a');
    expect(/** @type {HTMLButtonElement} */ (add).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Geohash cells/), { target: { value: 'tdr1y7d' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add area' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.path).toMatch(/^\/v1\/admin\/radar\/areas\/[0-9a-f-]{36}$/);
    expect(put?.body).toEqual({ clusterId: CLUSTER, name: 'Canteen', cells: ['tdr1y7d'] });
    expect(await screen.findByText('Saved "Canteen".')).toBeTruthy();
  });
});
