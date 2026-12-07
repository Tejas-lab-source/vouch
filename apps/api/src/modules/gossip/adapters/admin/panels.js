// @ts-check

/**
 * Gossip's admin panels (Phase 19, ADR 0072 to 0076). Rendered generically by the admin app.
 * No panel shows an author: `Reveal author` is admin-only, needs a reason, and is audited and
 * written to the personal-data access log. Moderators see posts, never people.
 */
const postColumns = [
  { field: 'createdAt', label: 'Posted', kind: 'timestamp' },
  { field: 'nickname', label: 'Nickname' },
  { field: 'body', label: 'Text' },
  { field: 'status', label: 'State', kind: 'status' },
  { field: 'category', label: 'Why', kind: 'status' },
  { field: 'reportCount', label: 'Reports' },
  { field: 'reportWeight', label: 'Weight' },
  { field: 'legalHold', label: 'Legal hold', kind: 'status' },
];

const restrictAction = {
  id: 'restrict',
  label: 'Restrict the author (identity stays hidden)',
  endpoint: 'adminRestrictGossipAuthor',
  needsNote: true,
  noteField: 'reason',
  confirm: true,
  danger: true,
};

const revealAction = {
  id: 'reveal',
  label: 'Reveal author (admin, logged)',
  endpoint: 'adminRevealGossipAuthor',
  needsNote: true,
  noteField: 'reason',
  confirm: true,
  acknowledge: 'I need this for a safety or legal reason and understand it is logged.',
  danger: true,
};

const CATEGORIES = [
  'threat',
  'sexual_violence',
  'self_harm',
  'hate',
  'harassment',
  'sexual',
  'drugs',
  'accusation',
  'misinformation',
  'name',
].map((value) => ({ value, label: value.replace('_', ' ') }));

/** The blocklist form fields, for both adding and editing a term. @param {boolean} edit */
const termFields = (edit) => [
  { name: 'term', label: 'Term', type: 'text', maxLength: 80, ...(edit ? { from: 'term' } : {}) },
  {
    name: 'severity',
    label: 'Severity',
    type: 'select',
    options: [
      { value: 'block', label: 'Block (never posted)' },
      { value: 'hold', label: 'Hold (a person decides)' },
    ],
    ...(edit ? { from: 'severity' } : { default: 'hold' }),
  },
  {
    name: 'category',
    label: 'Category',
    type: 'select',
    options: CATEGORIES,
    ...(edit ? { from: 'category' } : {}),
  },
  {
    name: 'lang',
    label: 'Language',
    type: 'select',
    options: [
      { value: 'any', label: 'Any' },
      { value: 'en', label: 'English' },
      { value: 'hi', label: 'Hindi (Devanagari)' },
      { value: 'hinglish', label: 'Hinglish' },
    ],
    ...(edit ? { from: 'lang' } : { default: 'any' }),
  },
  {
    name: 'wholeWord',
    label: 'Whole word only',
    type: 'checkbox',
    required: false,
    ...(edit ? { from: 'wholeWord' } : { default: false }),
  },
];

export const gossipPanels = [
  {
    id: 'gossip.urgent',
    module: 'gossip',
    title: 'Gossip: URGENT threats',
    roles: ['moderator', 'admin'],
    list: { endpoint: 'adminListGossipPosts', query: { queue: 'urgent' }, columns: postColumns },
    detail: null,
    actions: [
      {
        id: 'hold',
        label: 'Place a legal hold',
        endpoint: 'adminHoldGossipPost',
        body: { hold: true },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      restrictAction,
      revealAction,
    ],
  },
  {
    id: 'gossip.review',
    module: 'gossip',
    title: 'Gossip: posts to review',
    roles: ['moderator', 'admin'],
    list: { endpoint: 'adminListGossipPosts', query: { queue: 'held' }, columns: postColumns },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve (publish)',
        endpoint: 'adminDecideGossipPost',
        body: { decision: 'approve' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideGossipPost',
        body: { decision: 'reject' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
      restrictAction,
      revealAction,
    ],
  },
  {
    id: 'gossip.reported',
    module: 'gossip',
    title: 'Gossip: reported posts',
    roles: ['moderator', 'admin'],
    list: { endpoint: 'adminListGossipPosts', query: { queue: 'reported' }, columns: postColumns },
    detail: null,
    actions: [
      {
        id: 'keep',
        label: 'Keep it up (clear reports)',
        endpoint: 'adminDecideGossipPost',
        body: { decision: 'approve' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        showWhen: { field: 'hidden', equals: true },
      },
      {
        id: 'remove',
        label: 'Take it down',
        endpoint: 'adminRemoveGossipPost',
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
      restrictAction,
      revealAction,
    ],
  },
  {
    id: 'gossip.nicknames',
    module: 'gossip',
    title: 'Gossip: nicknames',
    roles: ['admin'],
    list: {
      endpoint: 'adminListGossipNicknames',
      columns: [
        { field: 'text', label: 'Nickname' },
        { field: 'enabled', label: 'On', kind: 'status' },
        { field: 'collisions', label: 'Colleges with a real-name clash' },
        { field: 'disabledColleges', label: 'Switched off at', kind: 'json' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'off',
        label: 'Switch off',
        endpoint: 'adminUpdateGossipNickname',
        body: { enabled: false },
        confirm: true,
      },
      {
        id: 'on',
        label: 'Switch on',
        endpoint: 'adminUpdateGossipNickname',
        body: { enabled: true },
      },
      {
        id: 'delete',
        label: 'Delete',
        endpoint: 'adminDeleteGossipNickname',
        confirm: true,
        danger: true,
      },
    ],
    forms: [
      {
        id: 'add',
        label: 'Add a nickname',
        endpoint: 'adminCreateGossipNickname',
        idField: 'id',
        fields: [{ name: 'text', label: 'Nickname', type: 'text', maxLength: 40 }],
      },
      {
        id: 'rename',
        label: 'Rename',
        endpoint: 'adminUpdateGossipNickname',
        target: 'row',
        fields: [{ name: 'text', label: 'Nickname', type: 'text', maxLength: 40, from: 'text' }],
      },
      {
        id: 'college',
        label: 'Switch at one college',
        endpoint: 'adminUpdateGossipNickname',
        target: 'row',
        fields: [
          {
            name: 'collegeId',
            label: 'College',
            type: 'select',
            optionsFrom: {
              endpoint: 'adminListGossipColleges',
              valueField: 'id',
              labelField: 'name',
            },
          },
          {
            name: 'collegeEnabled',
            label: 'On at this college',
            type: 'checkbox',
            required: false,
            default: true,
          },
        ],
      },
    ],
  },
  {
    id: 'gossip.blocklist',
    module: 'gossip',
    title: 'Gossip: blocklist (versioned)',
    roles: ['admin'],
    list: {
      endpoint: 'adminListGossipBlocklist',
      columns: [
        { field: 'term', label: 'Term' },
        { field: 'category', label: 'Category', kind: 'status' },
        { field: 'severity', label: 'Severity', kind: 'status' },
        { field: 'lang', label: 'Language' },
        { field: 'addedVersion', label: 'Added in version' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'remove',
        label: 'Remove term',
        endpoint: 'adminRemoveGossipBlocklistTerm',
        confirm: true,
        danger: true,
      },
    ],
    forms: [
      {
        id: 'add',
        label: 'Add a term',
        endpoint: 'adminAddGossipBlocklistTerm',
        idField: 'id',
        fields: termFields(false),
      },
      {
        id: 'edit',
        label: 'Edit (new version)',
        endpoint: 'adminUpdateGossipBlocklistTerm',
        target: 'row',
        idField: 'id',
        fields: termFields(true),
      },
    ],
  },
];
