// @ts-check
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cellBlock } from '../domain/cell.js';

/** Keyed hashes for private zones (ADR 0068). Keeps `domain/` free of Node built-ins. */

/**
 * The keyed hash of a cell (ADR 0068): `HMAC-SHA256(secret, cell)`.
 * @param {string} secret @param {string} cell
 * @returns {Buffer}
 */
export function hashCell(secret, cell) {
  return createHmac('sha256', secret).update(cell).digest();
}

/**
 * The 9 keyed hashes of the block around a cell, as stored for a private zone.
 * @param {string} secret @param {string} cell
 */
export function zoneHashes(secret, cell) {
  return cellBlock(cell).map((id) => hashCell(secret, id));
}

/**
 * Whether the cell lies in the zone (its hash is one of the zone's 9).
 * @param {string} secret @param {string} cell @param {readonly Buffer[]} hashes
 */
export function inZone(secret, cell, hashes) {
  const mine = hashCell(secret, cell);
  return hashes.some((h) => h.length === mine.length && timingSafeEqual(h, mine));
}

/**
 * The keyed operations radar needs, bound to the zone secret (kept out of `application/`).
 * @param {string | undefined} zoneSecret
 */
export function createRadarCrypto(zoneSecret) {
  const key = () => {
    if (!zoneSecret) throw new Error('RADAR_ZONE_SECRET is not set');
    return zoneSecret;
  };
  return {
    /** @param {string} cell */
    zoneHashes: (cell) => zoneHashes(key(), cell),
    /** @param {string} cell @param {readonly Buffer[]} hashes */
    inZone: (cell, hashes) => inZone(key(), cell, hashes),
  };
}
