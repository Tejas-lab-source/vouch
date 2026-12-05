// @ts-check
import { catalogLabel } from '@vouch/i18n';

/**
 * A feature in words. Interests and courses by name; lifestyle and diet in a short phrase.
 * @param {string} feature
 * @returns {string | null}
 */
export function featureLabel(feature) {
  const [kind, a, b] = feature.split(':');
  try {
    if (kind === 'i') return catalogLabel('interest', Number(a));
    if (kind === 'c') return `studying ${catalogLabel('course', Number(a))}`;
    if (kind === 'lf') return `looking for: ${(a ?? '').replaceAll('_', ' ')}`;
    if (kind === 'ls') return `${a}: ${(b ?? '').replaceAll('_', ' ')}`;
    if (kind === 'dg') return a === 'non_vegetarian' ? 'non-vegetarian diet' : 'vegetarian diet';
  } catch {
    return null;
  }
  return null;
}
