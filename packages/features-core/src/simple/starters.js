// @ts-check
import { catalogLabel, t } from '@vouch/i18n';

/**
 * Phase 33 (Stage 5, `chat.starters.v1`): one or two things two people share, and tap-to-send
 * first messages made from them. Only what the card shows the viewer is used (the server has
 * already left out hidden and private fields), compared with the viewer's own profile on this
 * device: nothing is sent anywhere to work it out. A starter is sent as a normal message, so
 * every chat check (text rules, rate limits, blocks) applies to it.
 */

/** @typedef {{ kind: 'interest' | 'language', id: number }} SharedThing */

/** Shared things shown at most (owner: 1–2). */
export const MAX_SHARED = 2;
/** Starters offered (owner: 3–4). */
export const MAX_STARTERS = 4;

/**
 * @param {{ interests?: readonly number[] | null, languages?: readonly number[] | null } | null | undefined} mine
 * @param {{ interests?: readonly number[] | null, languages?: readonly number[] | null } | null | undefined} card
 * @returns {SharedThing[]}
 */
export function sharedThings(mine, card, max = MAX_SHARED) {
  if (!mine || !card) return [];
  /**
   * @param {readonly number[] | null | undefined} own @param {readonly number[] | null | undefined} theirs
   * @param {'interest' | 'language'} kind
   */
  const common = (own, theirs, kind) => {
    const set = new Set(own ?? []);
    return (theirs ?? []).filter((id) => set.has(id)).map((id) => ({ kind, id }));
  };
  return [
    ...common(mine.interests, card.interests, 'interest'),
    ...common(mine.languages, card.languages, 'language'),
  ].slice(0, max);
}

/** @param {SharedThing} thing */
export const sharedLabel = (thing) => catalogLabel(thing.kind, thing.id);

/**
 * Three or four first messages, in the viewer's language: up to two from shared interests, one
 * from their first prompt, and a friendly hello. Ids are stable for analytics and tests.
 * @param {readonly SharedThing[]} shared
 * @param {{ name?: string, prompts?: readonly { promptId: number }[] | null } | null | undefined} card
 * @returns {{ id: string, text: string }[]}
 */
export function starterMessages(shared, card) {
  const interests = shared.filter((s) => s.kind === 'interest');
  /** @type {{ id: string, text: string }[]} */
  const out = [];
  const [first, second] = interests;
  if (first) {
    out.push({
      id: `interest-${first.id}`,
      text: t('simple.starter.interestOne', { thing: sharedLabel(first) }),
    });
    const next = second ?? first;
    out.push({
      id: `interest-${next.id}-b`,
      text: t('simple.starter.interestTwo', { thing: sharedLabel(next) }),
    });
  }
  const prompt = card?.prompts?.at(0);
  if (prompt) {
    out.push({
      id: `prompt-${prompt.promptId}`,
      text: t('simple.starter.prompt', { prompt: catalogLabel('prompt', prompt.promptId) }),
    });
  }
  out.push({
    id: 'hello',
    text: card?.name ? t('simple.starter.hello', { name: card.name }) : t('simple.starter.hi'),
  });
  if (out.length < 3) out.push({ id: 'week', text: t('simple.starter.week') });
  if (out.length < 3) out.push({ id: 'weekend', text: t('simple.starter.weekend') });
  return out.slice(0, MAX_STARTERS);
}
