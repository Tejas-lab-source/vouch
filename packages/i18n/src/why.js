// @ts-check
import { catalogLabel, enumLabel } from './catalog-labels.js';
import { t } from './translator.js';

/**
 * The sentence for one "Why this person?" reason (Phase 17, ADR 0059). A reason names only what
 * is on both cards; a label that is missing (an interest retired since) drops that item, and a
 * reason with nothing left says nothing (null).
 * @param {{ kind: string, [key: string]: any }} reason
 * @returns {string | null}
 */
export function reasonText(reason) {
  /** @param {(() => string)[]} makers */
  const labels = (makers) =>
    makers.flatMap((make) => {
      try {
        return [make()];
      } catch {
        return [];
      }
    });
  const list = (/** @type {string[]} */ items) =>
    items.length > 1 ? `${items.slice(0, -1).join(', ')} & ${items.at(-1)}` : (items[0] ?? '');
  switch (reason.kind) {
    case 'shared_interests': {
      const names = labels(
        (reason.interests ?? []).map(
          (/** @type {number} */ id) => () => catalogLabel('interest', id),
        ),
      );
      return names.length > 0 ? t('deck.why.sharedInterests', { list: list(names) }) : null;
    }
    case 'same_looking_for': {
      const [value] = labels([() => enumLabel('lookingFor', String(reason.value))]);
      return value ? t('deck.why.sameLookingFor', { value }) : null;
    }
    case 'shared_language': {
      const names = labels(
        (reason.languages ?? []).map(
          (/** @type {number} */ id) => () => catalogLabel('language', id),
        ),
      );
      return names.length > 0 ? t('deck.why.sharedLanguage', { list: list(names) }) : null;
    }
    case 'same_course': {
      const [course] = labels([() => catalogLabel('course', reason.course)]);
      return course ? t('deck.why.sameCourse', { course }) : null;
    }
    case 'shared_lifestyle': {
      const names = (reason.fields ?? []).flatMap((/** @type {string} */ f) =>
        ['drinking', 'smoking', 'workout', 'diet'].includes(f)
          ? [t(/** @type {any} */ (`deck.why.field.${f}`))]
          : [],
      );
      return names.length > 0 ? t('deck.why.sharedLifestyle', { list: list(names) }) : null;
    }
    case 'same_college':
      return t('deck.why.sameCollege');
    case 'new_here':
      return t('deck.why.newHere');
    case 'same_campus':
      return t('deck.why.sameCampus');
    default:
      return null;
  }
}

/**
 * Up to two sentences for a card's `why` (anything unreadable is left out).
 * @param {ReadonlyArray<{ kind: string, [key: string]: any }> | undefined} why
 * @returns {string[]}
 */
export const whyTexts = (why) =>
  (why ?? []).slice(0, 2).flatMap((r) => {
    const text = reasonText(r);
    return text ? [text] : [];
  });
