// @ts-check
import { defineSection, PromptsSectionData, PROMPTS_SECTION } from '@vouch/contracts';

/**
 * The `prompts` section (ADR 0050): the first real use of the sections extension point.
 * Registered through the module manifest's `sections` key.
 */
export const promptsSection = () =>
  defineSection({
    type: PROMPTS_SECTION.type,
    schemaVersion: PROMPTS_SECTION.schemaVersion,
    data: PromptsSectionData,
    owner: 'profiles',
  });

/**
 * A `profiles.cardFields` step: shows the prompts on the card as `card.prompts` and keeps the
 * generic `sections` list for section types other modules add. Runs on every card read, after
 * the Redis card cache, so an edit is visible as soon as the cache entry is invalidated.
 */
export const promptsCardStep = () => ({
  id: 'profiles.prompts',
  order: 10,
  /** @param {{ sections: { type: string, data: unknown }[] } & Record<string, unknown>} card */
  run: (card) => {
    const entry = card.sections.find((s) => s.type === PROMPTS_SECTION.type);
    const items = /** @type {{ items?: { promptId: number, answer: string }[] } | null} */ (
      entry?.data
    )?.items;
    if (!items || items.length === 0) return card;
    return {
      ...card,
      prompts: items.map(({ promptId, answer }) => ({ promptId, answer })),
      sections: card.sections.filter((s) => s.type !== PROMPTS_SECTION.type),
    };
  },
});
