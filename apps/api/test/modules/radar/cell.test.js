// @ts-check
import { describe, expect, it } from 'vitest';
import {
  bandOf,
  cellBlock,
  cellBounds,
  cellCentre,
  distanceM,
  encodeCell,
} from '../../../src/modules/radar/domain/cell.js';
import { createRadarCrypto } from '../../../src/modules/radar/adapters/crypto.js';

/** Radar's grid (Phase 18, ADR 0064): a plain geohash, cell centres, bands and keyed zone hashes. */
describe('radar grid', () => {
  it('matches the published geohash test vectors', () => {
    expect(encodeCell(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
    expect(encodeCell(42.6, -5.6, 5)).toBe('ezs42');
    expect(encodeCell(-25.382708, -49.265506, 8)).toBe('6gkzwgjz');
  });

  it('precision 7 is a cell of about 150 m, and the centre lies inside it', () => {
    const cell = encodeCell(12.9716, 77.5946);
    expect(cell).toHaveLength(7);
    const { latLo, latHi, lngLo, lngHi } = cellBounds(cell);
    const centre = cellCentre(cell);
    expect(centre.lat).toBeGreaterThan(latLo);
    expect(centre.lat).toBeLessThan(latHi);
    expect(centre.lng).toBeGreaterThan(lngLo);
    expect(centre.lng).toBeLessThan(lngHi);
    const width = distanceM({ lat: centre.lat, lng: lngLo }, { lat: centre.lat, lng: lngHi });
    const height = distanceM({ lat: latLo, lng: centre.lng }, { lat: latHi, lng: centre.lng });
    expect(width).toBeGreaterThan(130);
    expect(width).toBeLessThan(160);
    expect(height).toBeGreaterThan(130);
    expect(height).toBeLessThan(160);
  });

  it('every position in a cell snaps to the same cell centre (the position is lost)', () => {
    const cell = encodeCell(12.9716, 77.5946);
    const { latLo, latHi, lngLo, lngHi } = cellBounds(cell);
    for (const [a, b] of [
      [0.1, 0.1],
      [0.5, 0.5],
      [0.9, 0.9],
    ]) {
      const lat = latLo + (latHi - latLo) * /** @type {number} */ (a);
      const lng = lngLo + (lngHi - lngLo) * /** @type {number} */ (b);
      expect(encodeCell(lat, lng)).toBe(cell);
    }
  });

  it('a block is the cell and its 8 distinct neighbours, each about one cell away', () => {
    const cell = encodeCell(12.9716, 77.5946);
    const block = cellBlock(cell);
    expect(new Set(block).size).toBe(9);
    expect(block).toContain(cell);
    const centre = cellCentre(cell);
    for (const other of block) {
      expect(distanceM(centre, cellCentre(other))).toBeLessThan(230);
    }
  });

  it('bands: under 250 m very close, under 500 m nearby, under 1 km around, beyond that none', () => {
    expect(bandOf(0)).toBe('very_close');
    expect(bandOf(249.9)).toBe('very_close');
    expect(bandOf(250)).toBe('nearby');
    expect(bandOf(499)).toBe('nearby');
    expect(bandOf(500)).toBe('around');
    expect(bandOf(999)).toBe('around');
    expect(bandOf(1000)).toBeNull();
  });

  it('zone hashes: 9 keyed hashes; the cell and its neighbours match, two cells away does not', () => {
    const crypto = createRadarCrypto('a'.repeat(40));
    const cell = encodeCell(12.9716, 77.5946);
    const hashes = crypto.zoneHashes(cell);
    expect(hashes).toHaveLength(9);
    for (const h of hashes) expect(h).toHaveLength(32);
    // No cell id in the hash input leaks: the hashes are not the ids themselves.
    expect(hashes.map((h) => h.toString('latin1')).join('')).not.toContain(cell);
    for (const neighbour of cellBlock(cell)) expect(crypto.inZone(neighbour, hashes)).toBe(true);
    const far = encodeCell(12.9716 + 0.0029, 77.5946);
    expect(crypto.inZone(far, hashes)).toBe(false);
    // A different secret produces different hashes (rotation makes old zones stop matching).
    const other = createRadarCrypto('b'.repeat(40));
    expect(other.inZone(cell, hashes)).toBe(false);
  });
});
