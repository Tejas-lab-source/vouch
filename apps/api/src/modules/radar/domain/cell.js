// @ts-check
/**
 * Radar's grid (Phase 18, ADR 0064): geohash precision 7 (a cell of about 150 m), in plain code.
 * A phone's position is turned into a cell id first and the coordinates are dropped. Everything
 * after that works on cell centres. Pure functions; no I/O.
 */

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
/** Characters in a cell id (about 153 m by 153 m at the equator). */
export const CELL_PRECISION = 7;
const EARTH_RADIUS_M = 6_371_008.8;

/**
 * The cell id (geohash) of a position.
 * @param {number} lat @param {number} lng
 * @param {number} [precision]
 * @returns {string}
 */
export function encodeCell(lat, lng, precision = CELL_PRECISION) {
  let latLo = -90;
  let latHi = 90;
  let lngLo = -180;
  let lngHi = 180;
  let bits = 0;
  let bit = 0;
  let evenBit = true;
  let id = '';
  while (id.length < precision) {
    if (evenBit) {
      const mid = (lngLo + lngHi) / 2;
      if (lng >= mid) {
        bits = bits * 2 + 1;
        lngLo = mid;
      } else {
        bits *= 2;
        lngHi = mid;
      }
    } else {
      const mid = (latLo + latHi) / 2;
      if (lat >= mid) {
        bits = bits * 2 + 1;
        latLo = mid;
      } else {
        bits *= 2;
        latHi = mid;
      }
    }
    evenBit = !evenBit;
    bit += 1;
    if (bit === 5) {
      id += BASE32.charAt(bits);
      bits = 0;
      bit = 0;
    }
  }
  return id;
}

/**
 * The bounds of a cell.
 * @param {string} cell
 * @returns {{ latLo: number, latHi: number, lngLo: number, lngHi: number }}
 */
export function cellBounds(cell) {
  let latLo = -90;
  let latHi = 90;
  let lngLo = -180;
  let lngHi = 180;
  let evenBit = true;
  for (const char of cell) {
    const value = BASE32.indexOf(char);
    if (value < 0) throw new Error('not a cell id');
    for (let mask = 16; mask >= 1; mask >>= 1) {
      const set = (value & mask) !== 0;
      if (evenBit) {
        const mid = (lngLo + lngHi) / 2;
        if (set) lngLo = mid;
        else lngHi = mid;
      } else {
        const mid = (latLo + latHi) / 2;
        if (set) latLo = mid;
        else latHi = mid;
      }
      evenBit = !evenBit;
    }
  }
  return { latLo, latHi, lngLo, lngHi };
}

/**
 * The centre of a cell: the only position Radar keeps.
 * @param {string} cell
 * @returns {{ lat: number, lng: number }}
 */
export function cellCentre(cell) {
  const { latLo, latHi, lngLo, lngHi } = cellBounds(cell);
  return { lat: (latLo + latHi) / 2, lng: (lngLo + lngHi) / 2 };
}

/**
 * The cell and its 8 neighbours (9 ids; at the poles some repeat). Longitude wraps around.
 * @param {string} cell
 * @returns {string[]}
 */
export function cellBlock(cell) {
  const { latLo, latHi, lngLo, lngHi } = cellBounds(cell);
  const dLat = latHi - latLo;
  const dLng = lngHi - lngLo;
  const lat = (latLo + latHi) / 2;
  const lng = (lngLo + lngHi) / 2;
  /** @type {string[]} */
  const block = [];
  for (const i of [-1, 0, 1]) {
    for (const j of [-1, 0, 1]) {
      const nLat = Math.max(-89.999999, Math.min(89.999999, lat + i * dLat));
      let nLng = lng + j * dLng;
      if (nLng >= 180) nLng -= 360;
      if (nLng < -180) nLng += 360;
      block.push(encodeCell(nLat, nLng, cell.length));
    }
  }
  return block;
}

/**
 * Great-circle distance in metres between two points (haversine).
 * @param {{ lat: number, lng: number }} a @param {{ lat: number, lng: number }} b
 */
export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Band edges in metres (ADR 0064). */
export const BAND_EDGES_M = Object.freeze({ very_close: 250, nearby: 500, around: 1000 });

/**
 * The band for a distance between two cell centres, or null beyond 1 km.
 * @param {number} metres
 * @returns {'very_close' | 'nearby' | 'around' | null}
 */
export function bandOf(metres) {
  if (metres < BAND_EDGES_M.very_close) return 'very_close';
  if (metres < BAND_EDGES_M.nearby) return 'nearby';
  if (metres < BAND_EDGES_M.around) return 'around';
  return null;
}

/**
 * Moves a point by a number of metres east and north (small distances only).
 * @param {{ lat: number, lng: number }} point @param {number} eastM @param {number} northM
 */
export function displace(point, eastM, northM) {
  const rad = Math.PI / 180;
  return {
    lat: point.lat + northM / 110_574,
    lng: point.lng + eastM / (111_320 * Math.cos(point.lat * rad)),
  };
}

/**
 * The ISO 8601 week of a date, as `YYYY-Www` (UTC). The offset of a person's shown position
 * changes when this changes (ADR 0071).
 * @param {Date} date
 */
export function isoWeek(date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
