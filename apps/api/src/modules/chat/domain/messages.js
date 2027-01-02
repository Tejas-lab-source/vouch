// @ts-check

/** Body limits for `text` messages (contracts `MESSAGE_BODY`). */
export const BODY = Object.freeze({ min: 1, max: 1000 });

/**
 * Message kinds (ARCHITECTURE.md extension point: manifest key `messageKinds`). v1 has `text`
 * only; a later kind (for example `photo`) adds a validator here and to the contracts.
 */
export const MESSAGE_KINDS = new Map([
  [
    'text',
    {
      validate: (/** @type {string} */ body) => body.length >= BODY.min && body.length <= BODY.max,
    },
  ],
  // Phase 34 (Meet here): a plan card, posted by the server only (never sent by a client).
  ['meet', { validate: () => false }],
]);

// Moved to the shared @vouch/domain package (Phase 15B, ADR 0042), unchanged.
export { countLinks, linkRule } from '@vouch/domain/text-safety';
