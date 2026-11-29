// @ts-check

/**
 * Safety's admin panels (manifest key `admin.panels`, extension point 11). The admin app
 * renders them generically: a list endpoint with columns, an optional detail endpoint, and
 * actions that call admin endpoints with fixed body fields.
 */
export const safetyPanels = [
  // Phase 15A (ADR 0033): intimate images, impersonation, suspected minors and other priority
  // cases, most urgent deadline first. Intimate images are already disabled (no human in the
  // loop); "Restore" undoes that after review and marks the report wrongful.
  {
    id: 'safety.priority-cases',
    module: 'safety',
    title: 'Priority cases',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListReports',
      query: { priority: 'any_priority' },
      columns: [
        { field: 'slaDueAt', label: 'Due', kind: 'timestamp' },
        { field: 'priority', label: 'Priority', kind: 'status' },
        { field: 'category', label: 'Category' },
        { field: 'via', label: 'Via' },
        { field: 'contentDisabledAt', label: 'Disabled', kind: 'timestamp' },
        { field: 'burst', label: 'Possible burst' },
        { field: 'targetId', label: 'Reported user', kind: 'user' },
        { field: 'createdAt', label: 'Reported', kind: 'timestamp' },
      ],
    },
    detail: {
      endpoint: 'adminGetReport',
      fields: [
        { field: 'category', label: 'Category' },
        { field: 'evidence.note', label: 'Reporter’s note' },
        { field: 'evidence.card', label: 'Profile at report time', kind: 'json' },
        { field: 'evidence.messages', label: 'Last messages', kind: 'json' },
        { field: 'priorReportsAgainstTarget', label: 'Other reports against this user' },
      ],
    },
    actions: [
      {
        id: 'restore',
        label: 'Restore (wrongful report)',
        endpoint: 'adminActOnReport',
        body: { action: 'restore' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'request_verification',
        label: 'Ask for a face check',
        endpoint: 'adminActOnReport',
        body: { action: 'request_verification' },
        needsNote: true,
      },
      {
        id: 'warn',
        label: 'Warn',
        endpoint: 'adminActOnReport',
        body: { action: 'warn' },
        needsNote: true,
      },
      {
        id: 'hide',
        label: 'Keep hidden',
        endpoint: 'adminActOnReport',
        body: { action: 'hide' },
        needsNote: true,
      },
      {
        id: 'ban',
        label: 'Ban user',
        endpoint: 'adminActOnReport',
        body: { action: 'ban' },
        needsNote: true,
        confirm: true,
        danger: true,
      },
    ],
  },
  // Phase 15A (ADR 0034): messages matched by the versioned chat-scanning rules.
  {
    id: 'safety.chat-flags',
    module: 'safety',
    title: 'Chat flags',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListChatFlags',
      columns: [
        { field: 'createdAt', label: 'Flagged', kind: 'timestamp' },
        { field: 'ruleId', label: 'Rule' },
        { field: 'ruleVersion', label: 'Version' },
        { field: 'severity', label: 'Severity', kind: 'status' },
        { field: 'senderId', label: 'Sender', kind: 'user' },
        { field: 'context', label: 'Messages', kind: 'json' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'confirm',
        label: 'Confirm (files a report)',
        endpoint: 'adminDecideChatFlag',
        body: { decision: 'confirmed' },
      },
      {
        id: 'dismiss',
        label: 'Dismiss',
        endpoint: 'adminDecideChatFlag',
        body: { decision: 'dismissed' },
      },
    ],
  },
  {
    id: 'safety.chat-rules',
    module: 'safety',
    title: 'Chat rule precision',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminChatRulePrecision',
      columns: [
        { field: 'key', label: 'Rule' },
        { field: 'confirmed', label: 'Confirmed' },
        { field: 'dismissed', label: 'Dismissed' },
        { field: 'open', label: 'Open' },
        { field: 'precision', label: 'Precision' },
      ],
    },
    detail: null,
    actions: [],
  },
  // Phase 15A (ADR 0035): ban appeals, decided by someone other than whoever banned.
  {
    id: 'safety.appeals',
    module: 'safety',
    title: 'Appeals',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListAppeals',
      columns: [
        { field: 'createdAt', label: 'Appealed', kind: 'timestamp' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'banReason', label: 'Ban reason' },
        { field: 'statement', label: 'Statement' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'uphold',
        label: 'Uphold the ban',
        endpoint: 'adminDecideAppeal',
        body: { decision: 'upheld' },
        needsNote: true,
      },
      {
        id: 'overturn',
        label: 'Overturn (lift the ban)',
        endpoint: 'adminDecideAppeal',
        body: { decision: 'overturned' },
        needsNote: true,
        confirm: true,
      },
    ],
  },
  {
    id: 'safety.verification-requests',
    module: 'safety',
    title: 'Face check requests',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListVerificationRequests',
      columns: [
        { field: 'createdAt', label: 'Asked', kind: 'timestamp' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'reason', label: 'Reason' },
        { field: 'dueAt', label: 'Due', kind: 'timestamp' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: null,
    actions: [],
  },
  {
    id: 'safety.reports',
    module: 'safety',
    title: 'Reports',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListReports',
      columns: [
        { field: 'createdAt', label: 'Reported', kind: 'timestamp' },
        { field: 'reason', label: 'Reason' },
        { field: 'context', label: 'Where' },
        { field: 'targetId', label: 'Reported user', kind: 'user' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: {
      endpoint: 'adminGetReport',
      fields: [
        { field: 'reason', label: 'Reason' },
        { field: 'evidence.note', label: 'Reporter’s note' },
        { field: 'evidence.card', label: 'Profile at report time', kind: 'json' },
        { field: 'evidence.messages', label: 'Last messages', kind: 'json' },
        { field: 'priorReportsAgainstTarget', label: 'Other reports against this user' },
      ],
    },
    actions: [
      {
        id: 'dismiss',
        label: 'Dismiss',
        endpoint: 'adminActOnReport',
        body: { action: 'dismiss' },
        needsNote: true,
      },
      {
        id: 'warn',
        label: 'Warn',
        endpoint: 'adminActOnReport',
        body: { action: 'warn' },
        needsNote: true,
      },
      {
        id: 'hide',
        label: 'Hide profile',
        endpoint: 'adminActOnReport',
        body: { action: 'hide' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'unhide',
        label: 'Unhide profile',
        endpoint: 'adminActOnReport',
        body: { action: 'unhide' },
        needsNote: true,
      },
      {
        id: 'ban',
        label: 'Ban user',
        endpoint: 'adminActOnReport',
        body: { action: 'ban' },
        needsNote: true,
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'safety.photo-reviews',
    module: 'safety',
    title: 'Photo review',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListPhotoReviews',
      columns: [
        { field: 'urls.w400', label: 'Photo', kind: 'image' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'flaggedAt', label: 'Flagged', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecidePhoto',
        body: { decision: 'approve' },
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecidePhoto',
        body: { decision: 'reject' },
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'safety.verification-reviews',
    module: 'safety',
    title: 'ID verification',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListVerificationReviews',
      columns: [
        { field: 'idImageUrl', label: 'Student ID', kind: 'image' },
        { field: 'selfieImageUrl', label: 'Selfie', kind: 'image' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'submittedAt', label: 'Submitted', kind: 'timestamp' },
        // Phase 15A, Path 2: the face scores, what the student stated, possible duplicates.
        // Encrypted images are opened one at a time from the row (logged).
        { field: 'path', label: 'Path', kind: 'status' },
        { field: 'faceMatch', label: 'Face match', kind: 'text' },
        { field: 'livenessConfidence', label: 'Liveness', kind: 'text' },
        { field: 'stated', label: 'Stated', kind: 'json' },
        { field: 'possibleDuplicates', label: 'Same face', kind: 'json' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideVerification',
        body: { decision: 'approve' },
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideVerification',
        body: { decision: 'reject' },
        confirm: true,
      },
    ],
  },
  {
    id: 'safety.bans',
    module: 'safety',
    title: 'Bans',
    roles: ['admin'],
    list: {
      endpoint: 'adminListBans',
      columns: [
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'reason', label: 'Reason' },
        { field: 'createdAt', label: 'Banned', kind: 'timestamp' },
        { field: 'expiresAt', label: 'Ends', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [{ id: 'lift', label: 'Lift ban', endpoint: 'adminLiftBan', confirm: true }],
  },
];
