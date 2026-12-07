// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { GAMES } from '../domain/games/catalog.js';
import { isChoiceKind, lintPrompt } from '../domain/games/linter.js';

/**
 * The deck manager's staff API (ADR 0099): list with skip statistics, lint, create, edit and
 * retire. Admin-only and audited by the admin module that wraps it. Every save runs the deck
 * linter: a prompt that asks for photos, a meeting, a place, contact details, money or anything
 * sexual or dangerous is rejected, in English, Hindi and Hinglish.
 * @param {import('../ports.js').ChatDeps} deps
 */
export function makeGameDecks({ uow, read, clock, newId }) {
  /** @param {any} p */
  const view = (p) => ({
    id: p.id,
    game: p.game,
    kind: p.kind,
    intensity: p.intensity,
    deck: p.deck,
    lang: p.lang,
    collegeId: p.collegeId ?? null,
    text: p.text,
    options: p.options ?? null,
    status: p.status,
    version: p.version,
    seeded: p.seedKey !== null && p.seedKey !== undefined,
    shown: p.shown,
    skipped: p.skipped,
    skipRate: p.shown > 0 ? Math.min(1, p.skipped / p.shown) : 0,
    updatedAt: p.updatedAt.toISOString(),
  });

  /** The linter, plus the shape rules (which kinds a game uses, how many options). @param {any} input */
  function lint(input) {
    /** @type {{ rule: string, match: string }[]} */
    const hits = [];
    const game = Object.hasOwn(GAMES, input.game)
      ? GAMES[/** @type {keyof typeof GAMES} */ (input.game)]
      : null;
    if (!game || !(/** @type {readonly string[]} */ (game.prompts).includes(input.kind))) {
      hits.push({ rule: 'shape', match: 'kind' });
    }
    const options = input.options ?? null;
    if (input.kind === 'pair' && options?.length !== 2)
      hits.push({ rule: 'shape', match: 'options' });
    if (input.kind === 'quiz' && !(options && options.length >= 2 && options.length <= 6))
      hits.push({ rule: 'shape', match: 'options' });
    if (['truth', 'dare', 'statement'].includes(input.kind) && options)
      hits.push({ rule: 'shape', match: 'options' });
    if (input.deck !== 'campus' && input.collegeId) hits.push({ rule: 'shape', match: 'college' });
    hits.push(
      ...lintPrompt(
        { text: input.text, options },
        { campus: input.deck === 'campus', choice: isChoiceKind(input.kind) },
      ),
    );
    return { ok: hits.length === 0, hits };
  }

  /** @param {any} input */
  function mustPass(input) {
    const r = lint(input);
    if (!r.ok) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: `The deck linter rejected this prompt: ${[...new Set(r.hits.map((h) => h.rule))].join(', ')}.`,
      });
    }
  }

  /** @param {string | undefined} cursor */
  const decode = (cursor) => {
    if (!cursor) return null;
    const [key = '', id = ''] = Buffer.from(cursor, 'base64url').toString().split('|');
    return /^[0-9a-f-]{36}$/.test(id) && key !== '' ? { key, id } : null;
  };

  return {
    admin: {
      lint: async (/** @type {any} */ input) => lint(input),
      /** @param {any} q */
      async list(q) {
        const rows = await read((stores) =>
          stores.gamePrompts.list({
            game: q.game,
            deck: q.deck,
            lang: q.lang,
            status: q.status ?? 'active',
            sort: q.sort ?? 'newest',
            after: decode(q.cursor),
            limit: (q.limit ?? 50) + 1,
          }),
        );
        const limit = q.limit ?? 50;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        const key = (/** @type {any} */ r) =>
          (q.sort ?? 'newest') === 'skipped' ? String(r.skipped) : r.updatedAt.toISOString();
        return {
          items: page.map(view),
          nextCursor:
            rows.length > limit && last
              ? Buffer.from(`${key(last)}|${last.id}`).toString('base64url')
              : null,
        };
      },
      /** @param {{ input: any, staffId: string, trail: any }} p */
      async create({ input, staffId, trail }) {
        mustPass(input);
        const id = newId();
        const at = clock.now();
        const row = await uow.run(async ({ stores, emit }) => {
          await stores.gamePrompts.insert({
            id,
            game: input.game,
            kind: input.kind,
            intensity: input.intensity,
            deck: input.deck,
            lang: input.lang,
            collegeId: input.collegeId ?? null,
            text: input.text,
            options: input.options ?? null,
            createdBy: staffId,
            at,
          });
          await recordAudit(emit, trail, {
            action: 'chat.game_prompt_created',
            targetType: 'game_prompt',
            targetId: id,
          });
          return stores.gamePrompts.get(id);
        });
        return view(row);
      },
      /** @param {{ id: string, input: any, trail: any }} p */
      async update({ id, input, trail }) {
        mustPass(input);
        const at = clock.now();
        const row = await uow.run(async ({ stores, emit }) => {
          if (!(await stores.gamePrompts.getForUpdate(id))) return null;
          await stores.gamePrompts.update(id, {
            game: input.game,
            kind: input.kind,
            intensity: input.intensity,
            deck: input.deck,
            lang: input.lang,
            collegeId: input.collegeId ?? null,
            text: input.text,
            options: input.options ?? null,
            at,
          });
          await recordAudit(emit, trail, {
            action: 'chat.game_prompt_updated',
            targetType: 'game_prompt',
            targetId: id,
          });
          return stores.gamePrompts.get(id);
        });
        if (!row) throw new ServiceError('NOT_FOUND');
        return view(row);
      },
      /** @param {{ id: string, trail: any }} p */
      async retire({ id, trail }) {
        const at = clock.now();
        const row = await uow.run(async ({ stores, emit }) => {
          if (!(await stores.gamePrompts.getForUpdate(id))) return null;
          await stores.gamePrompts.retire(id, at);
          await recordAudit(emit, trail, {
            action: 'chat.game_prompt_retired',
            targetType: 'game_prompt',
            targetId: id,
          });
          return stores.gamePrompts.get(id);
        });
        if (!row) throw new ServiceError('NOT_FOUND');
        return view(row);
      },
    },
  };
}
