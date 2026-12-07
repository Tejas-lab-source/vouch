// @ts-check

/**
 * The chat game deck manager (Phase 22, ADR 0099). Admin only; every change is audited. Shows
 * the often-skipped prompts first so a bad prompt is easy to find and retire (which takes effect
 * within seconds, mid-game included). Adding or editing a prompt needs the form (the deck linter
 * must pass); retiring is one click.
 */
/** The prompt form's fields, for both adding and editing. @param {boolean} edit */
const promptFields = (edit) => {
  /** @param {string} name @param {string} label @param {string[]} values @param {string} [dflt] */
  const select = (name, label, values, dflt) => ({
    name,
    label,
    type: /** @type {const} */ ('select'),
    options: values.map((value) => ({ value, label: value })),
    ...(edit ? { from: name } : dflt ? { default: dflt } : {}),
  });
  return [
    select('game', 'Game', [
      'truth_or_dare',
      'would_you_rather',
      'this_or_that',
      'two_truths',
      'compat_quiz',
      'never_have_i_ever',
      'emoji_movie',
      'twenty_questions',
      'guess_my_answer',
    ]),
    select('kind', 'Kind', ['truth', 'dare', 'pair', 'quiz', 'statement']),
    select('intensity', 'Intensity', ['chill', 'flirty'], 'chill'),
    select('deck', 'Deck', ['general', 'campus'], 'general'),
    select('lang', 'Language', ['en', 'hi', 'hinglish'], 'en'),
    {
      name: 'text',
      label: 'Prompt (the deck linter must pass)',
      type: /** @type {const} */ ('text'),
      maxLength: 200,
      ...(edit ? { from: 'text' } : {}),
    },
    {
      name: 'options',
      label: 'Options, separated by | (pairs and quiz questions only)',
      type: /** @type {const} */ ('text'),
      required: false,
      maxLength: 400,
      list: /** @type {const} */ ('|'),
      ...(edit ? { from: 'options' } : {}),
    },
    {
      name: 'collegeId',
      label: 'College id (Campus Edition only; empty = a template for every college)',
      type: /** @type {const} */ ('text'),
      required: false,
      maxLength: 40,
      ...(edit ? { from: 'collegeId' } : {}),
    },
  ];
};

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
    forms: [
      {
        id: 'add',
        label: 'Add a prompt',
        endpoint: 'adminCreateGamePrompt',
        fields: promptFields(false),
      },
      {
        id: 'edit',
        label: 'Edit (new version)',
        endpoint: 'adminUpdateGamePrompt',
        target: 'row',
        fields: promptFields(true),
      },
    ],
  },
];
