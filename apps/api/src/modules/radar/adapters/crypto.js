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
 * The keyed operations radar needs, bound to the secrets (kept out of `application/`).
 * @param {string | undefined} zoneSecret @param {string | undefined} [angleSecret]
 */
export function createRadarCrypto(zoneSecret, angleSecret) {
  const key = () => {
    if (!zoneSecret) throw new Error('RADAR_ZONE_SECRET is not set');
    return zoneSecret;
  };
  const angleKey = () => {
    if (!angleSecret) throw new Error('RADAR_ANGLE_SECRET is not set');
    return angleSecret;
  };
  return {
    /**
     * One keyed value per (viewer, target, session) that drives BOTH the angle shown on a card
     * and the order of the cards (ADR 0064), so neither can say anything about distance:
     * `HMAC-SHA256(RADAR_ANGLE_SECRET, viewer|target|session)`; the first 2 bytes give the angle
     * (0 to 359) and the next 4 the sort key. It is stable within a session.
     * @param {string} viewerId @param {string} targetId @param {string} sessionId
     */
    cardKey: (viewerId, targetId, sessionId) => {
      const digest = createHmac('sha256', angleKey())
        .update(`${viewerId}|${targetId}|${sessionId}`)
        .digest();
      return { angle: digest.readUInt16BE(0) % 360, order: digest.readUInt32BE(2) };
    },
    /**
     * The offset (metres east, north) at which a person is shown, within `maxM` of their cell
     * centre (ADR 0071): `HMAC-SHA256(RADAR_ANGLE_SECRET, target | true cell | ISO week)`. It does
     * not depend on the viewer or the session, so repeated looks cannot average it out; it changes
     * only when the person's cell changes or the week rolls over. Uniform over the disc.
     * @param {string} targetId @param {string} cell @param {string} week @param {number} maxM
     */
    offset: (targetId, cell, week, maxM) => {
      if (maxM <= 0) return { east: 0, north: 0 };
      const digest = createHmac('sha256', angleKey())
        .update(`offset|${targetId}|${cell}|${week}`)
        .digest();
      const angle = (digest.readUInt16BE(0) / 65_536) * 2 * Math.PI;
      const radius = maxM * Math.sqrt(digest.readUInt32BE(2) / 4_294_967_296);
      return { east: radius * Math.cos(angle), north: radius * Math.sin(angle) };
    },
    /**
     * A keyed tag of a cell for counting distinct cells in an hour. It is a hash, not a cell,
     * and it is only ever counted (a HyperLogLog), never listed.
     * @param {string} userId @param {string} cell
     */
    cellTag: (userId, cell) =>
      createHmac('sha256', angleKey()).update(`cell|${userId}|${cell}`).digest('hex'),
    /** @param {string} cell */
    zoneHashes: (cell) => zoneHashes(key(), cell),
    /** @param {string} cell @param {readonly Buffer[]} hashes */
    inZone: (cell, hashes) => inZone(key(), cell, hashes),
  };
}
