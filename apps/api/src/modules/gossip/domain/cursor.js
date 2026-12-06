// @ts-check

/** Opaque `(time, id)` cursors for Gossip lists. @param {{ at: Date | string, id: string }} row */
export const encodeCursor = (row) =>
  Buffer.from(`${new Date(row.at).toISOString()}|${row.id}`, 'utf8').toString('base64url');

/** @param {string | undefined} cursor @returns {{ at: string, id: string } | null} */
export function decodeCursor(cursor) {
  if (!cursor) return null;
  const [at, id, extra] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (extra !== undefined || !at || !id || Number.isNaN(Date.parse(at))) return null;
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return { at, id };
}
