// @ts-check

/**
 * The chat game deck manager (Phase 22, ADR 0099). Admin only; every change is audited. Shows
 * the often-skipped prompts first so a bad prompt is easy to find and retire (which takes effect
 * within seconds, mid-game included). Adding or editing a prompt needs the form (the deck linter
 * must pass); retiring is one click.
 */
export const gamePanels = [
  {
    id: 'chat.game-decks',
    module: 'chat',
    title: 'Chat games: decks (often skipped first)',
    roles: ['admin'],
    list: {
      endpoint: 'adminListGamePrompts',
      query: { status: 'active', sort: 'skipped' },
      columns: [
        { field: 'game', label: 'Game', kind: 'status' },
        { field: 'kind', label: 'Kind' },
        { field: 'intensity', label: 'Intensity', kind: 'status' },
        { field: 'deck', label: 'Deck', kind: 'status' },
        { field: 'lang', label: 'Language' },
        { field: 'text', label: 'Prompt' },
        { field: 'shown', label: 'Shown' },
        { field: 'skipped', label: 'Skipped' },
        { field: 'skipRate', label: 'Skip rate' },
        { field: 'updatedAt', label: 'Changed', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'retire',
        label: 'Retire this prompt',
        endpoint: 'adminRetireGamePrompt',
        confirm: true,
      },
    ],
  },
];
