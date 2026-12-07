// @ts-check

/**
 * A new UUIDv7 (time-ordered), for the ids a create or an edit sends so a retry is safe.
 * @param {number} [now] milliseconds since the epoch (tests pass a fixed time)
 * @returns {string}
 */
export function uuidv7(now = Date.now()) {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let ms = BigInt(now);
  for (let i = 5; i >= 0; i -= 1) {
    bytes.set([Number(ms & 0xffn)], i);
    ms >>= 8n;
  }
  bytes.set([((bytes.at(6) ?? 0) & 0x0f) | 0x70], 6);
  bytes.set([((bytes.at(8) ?? 0) & 0x3f) | 0x80], 8);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
