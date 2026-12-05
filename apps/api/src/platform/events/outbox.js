// @ts-check
import { AppError } from '../errors.js';

/**
 * Writes one domain event to `platform.outbox` inside the caller's transaction. The payload is
 * validated against the event's contract first, so a malformed event never leaves the module.
 * @param {import('postgres').TransactionSql} tx
 * @param {import('@vouch/contracts').EventDefinition} event
 * @param {unknown} payload
 * @param {string | null} traceId
 * @returns {Promise<number>} The outbox id (the event id consumers deduplicate on).
 */
export async function insertOutbox(tx, event, payload, traceId) {
  const parsed = event.payload.safeParse(payload);
  if (!parsed.success) {
    throw new AppError('INTERNAL', {
      message: `invalid payload for ${event.name}`,
      cause: parsed.error,
    });
  }
  const [row] = await tx`
    INSERT INTO platform.outbox (name, version, payload, trace_id)
    VALUES (${event.name}, ${event.version}, ${tx.json(/** @type {any} */ (parsed.data))}, ${traceId})
    RETURNING id`;
  return Number(row.id);
}

/**
 * Writes many events of one kind in one statement (batch consumers and jobs, Phase 16). Every
 * payload is validated first; the whole batch fails if one is malformed.
 * @param {import('postgres').TransactionSql} tx
 * @param {import('@vouch/contracts').EventDefinition} event
 * @param {readonly unknown[]} payloads
 * @param {string | null} traceId
 * @returns {Promise<number>} How many events were written.
 */
export async function insertOutboxMany(tx, event, payloads, traceId) {
  if (payloads.length === 0) return 0;
  const parsed = payloads.map((payload) => {
    const result = event.payload.safeParse(payload);
    if (!result.success) {
      throw new AppError('INTERNAL', {
        message: `invalid payload for ${event.name}`,
        cause: result.error,
      });
    }
    return JSON.stringify(result.data);
  });
  const rows = await tx`
    INSERT INTO platform.outbox (name, version, payload, trace_id)
    SELECT ${event.name}, ${event.version}, p::jsonb, ${traceId}
    FROM unnest(${parsed}::text[]) AS p
    RETURNING id`;
  return rows.length;
}
