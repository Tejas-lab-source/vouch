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
  // Phase 15B (ADR 0041): reports on club posts and clubs. They name the post or club, never a
  // person (posters are anonymous). NCII and impersonation are disabled at once, pending review.
  {
    id: 'safety.content-reports',
    module: 'safety',
    title: 'Reports on club posts and clubs',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListContentReports',
      columns: [
        { field: 'createdAt', label: 'Reported', kind: 'timestamp' },
        { field: 'targetType', label: 'What', kind: 'status' },
        { field: 'category', label: 'Category', kind: 'status' },
        { field: 'priority', label: 'Priority', kind: 'status' },
        { field: 'slaDueAt', label: 'Due', kind: 'timestamp' },
        { field: 'contentDisabledAt', label: 'Disabled', kind: 'timestamp' },
        { field: 'note', label: 'Note' },
        { field: 'snapshot', label: 'As reported', kind: 'json' },
        { field: 'reporterId', label: 'Reporter', kind: 'user' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'restore',
        label: 'Restore (no problem)',
        endpoint: 'adminActOnContentReport',
        body: { action: 'restore' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'hide',
        label: 'Keep disabled',
        endpoint: 'adminActOnContentReport',
        body: { action: 'hide' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'remove',
        label: 'Remove (admin)',
        endpoint: 'adminActOnContentReport',
        body: { action: 'remove' },
        needsNote: true,
        confirm: true,
        danger: true,
      },
      {
        id: 'dismiss',
        label: 'Dismiss',
        endpoint: 'adminActOnContentReport',
        body: { action: 'dismiss' },
        needsNote: true,
        confirm: true,
      },
    ],
  },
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
  // Phase 30 (ADR 0140, owner fix 1): automatic face approvals whose face template failed
  // every retry. The account stays "checking" until the template is saved; Retry is safe to
  // repeat (one template per account; a duplicate found then goes to Verification reviews).
  {
    id: 'safety.face-templates',
    module: 'safety',
    title: 'Face templates not saved',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListFaceTemplateFailures',
      columns: [
        { field: 'approvedAt', label: 'Approved', kind: 'timestamp' },
        { field: 'userPublicId', label: 'User', kind: 'user' },
        { field: 'attempts', label: 'Tries' },
        { field: 'error', label: 'Last error' },
      ],
    },
    detail: null,
    actions: [{ id: 'retry', label: 'Retry now', endpoint: 'adminRetryFaceTemplate', body: {} }],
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
    // Owner rule (ADR 0035): a requested face check is never matched against the profile
    // photos. Path 1 checks wait here (in review): the moderator opens the sealed best frame,
    // looks at it next to the profile photos and passes or fails it. A profile photo without a
    // face is never a reason to fail.
    list: {
      endpoint: 'adminListVerificationRequests',
      query: { status: 'in_review' },
      alert: {
        field: 'possibleBanEvasion',
        label: 'Possible ban evasion: the face matches a banned account',
      },
      columns: [
        { field: 'createdAt', label: 'Asked', kind: 'timestamp' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'reason', label: 'Reason' },
        { field: 'possibleBanEvasion', label: 'Possible ban evasion', kind: 'status' },
        { field: 'profilePhotoUrls', label: 'Profile photo', kind: 'image' },
        { field: 'dueAt', label: 'Due', kind: 'timestamp' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'pass',
        label: 'Pass (same person)',
        endpoint: 'adminDecideVerificationRequest',
        body: { decision: 'pass' },
        needsNote: true,
        confirm: true,
        showWhen: { field: 'possibleBanEvasion', equals: false },
      },
      {
        id: 'pass_override',
        label: 'Pass despite possible ban evasion',
        endpoint: 'adminDecideVerificationRequest',
        body: { decision: 'pass', overrideBanEvasion: true },
        needsNote: true,
        confirm: true,
        danger: true,
        showWhen: { field: 'possibleBanEvasion', equals: true },
        hideWhen: { field: 'confirmCollege', equals: true },
        acknowledge: 'I checked: this is not the banned person (override, audited).',
      },
      {
        id: 'fail',
        label: 'Fail (not the same person)',
        endpoint: 'adminDecideVerificationRequest',
        body: { decision: 'fail' },
        needsNote: true,
        confirm: true,
      },
    ],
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
      // Phase 15A: a same-face account with an active ban is named at the top of the view.
      alert: {
        field: 'possibleBanEvasion',
        label: 'Possible ban evasion: the face matches a banned account',
      },
      columns: [
        { field: 'possibleBanEvasion', label: 'Possible ban evasion', kind: 'status' },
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
        // Phase 30 (ADR 0140): why a face sign-up waits for a person (staff only), and the
        // college a face account claimed (to confirm against the student ID, never as fact).
        { field: 'reviewReason', label: 'Held because', kind: 'status' },
        { field: 'claimedCollegeName', label: 'Claimed college', kind: 'text' },
        // Phase 31 (ADR 0144): a face account made without the phone step.
        {
          field: 'phoneVerified',
          label: 'Phone',
          kind: 'text',
          plainWhen: [
            { field: 'phoneVerified', equals: 'true', text: 'Phone verified' },
            { field: 'phoneVerified', equals: 'false', text: 'Phone not verified' },
          ],
        },
      ],
    },
    detail: null,
    // Phase 30 (A3): a face account's student ID (`confirmCollege`) is approved only through the
    // form below, which names the college the ID shows.
    forms: [
      {
        id: 'approve_student',
        label: 'Approve student ID (confirm college)',
        endpoint: 'adminDecideVerification',
        target: 'row',
        body: { decision: 'approve' },
        showWhen: { field: 'confirmCollege', equals: true },
        hideWhen: { field: 'possibleBanEvasion', equals: true },
        fields: [
          {
            name: 'confirmedCollegeId',
            label: 'College shown on the student ID',
            type: 'select',
            optionsFrom: {
              endpoint: 'adminListVerificationColleges',
              valueField: 'id',
              labelField: 'name',
            },
          },
        ],
      },
      {
        id: 'approve_student_override',
        label: 'Approve student ID despite possible ban evasion',
        endpoint: 'adminDecideVerification',
        target: 'row',
        body: { decision: 'approve', overrideBanEvasion: true },
        showWhen: { field: 'possibleBanEvasion', equals: true },
        hideWhen: { field: 'confirmCollege', equals: false },
        fields: [
          {
            name: 'confirmedCollegeId',
            label: 'College shown on the student ID',
            type: 'select',
            optionsFrom: {
              endpoint: 'adminListVerificationColleges',
              valueField: 'id',
              labelField: 'name',
            },
          },
          {
            name: 'reason',
            label: 'Why this is not the banned person (kept on the review, audited)',
            maxLength: 500,
          },
        ],
      },
    ],
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideVerification',
        body: { decision: 'approve' },
        confirm: true,
        showWhen: { field: 'possibleBanEvasion', equals: false },
        hideWhen: { field: 'confirmCollege', equals: true },
      },
      // Never rejected automatically (twins, false matches): an explicit, written, audited override.
      {
        id: 'approve_override',
        label: 'Approve despite possible ban evasion',
        endpoint: 'adminDecideVerification',
        body: { decision: 'approve', overrideBanEvasion: true },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
        showWhen: { field: 'possibleBanEvasion', equals: true },
        acknowledge: 'I checked: this is not the banned person (override, audited).',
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
  // Phase 18 (ADR 0069): feature restrictions. Automatic ones wait here for a moderator.
  {
    id: 'safety.restrictions-review',
    module: 'safety',
    title: 'Restrictions to review (Radar and Gossip)',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListRestrictions',
      query: { review: 'pending' },
      columns: [
        { field: 'createdAt', label: 'Restricted', kind: 'timestamp' },
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'feature', label: 'Feature' },
        { field: 'trigger', label: 'Why' },
        { field: 'reason', label: 'Reason' },
        { field: 'expiresAt', label: 'Ends', kind: 'timestamp' },
      ],
    },
    detail: {
      endpoint: 'adminGetRestriction',
      fields: [
        { field: 'anomalyCount', label: 'Discarded pings (anomaly)' },
        { field: 'reports', label: 'Reports counted (with weight)', kind: 'json' },
      ],
    },
    actions: [
      {
        id: 'keep',
        label: 'Keep the restriction',
        endpoint: 'adminReviewRestriction',
        body: { decision: 'keep' },
        confirm: true,
      },
      {
        id: 'lift',
        label: 'Lift the restriction',
        endpoint: 'adminLiftRestriction',
        confirm: true,
      },
    ],
  },
  {
    id: 'safety.restrictions',
    module: 'safety',
    title: 'Feature restrictions',
    roles: ['admin'],
    list: {
      endpoint: 'adminListRestrictions',
      columns: [
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'feature', label: 'Feature' },
        { field: 'source', label: 'Source' },
        { field: 'reason', label: 'Reason' },
        { field: 'createdAt', label: 'Restricted', kind: 'timestamp' },
        { field: 'expiresAt', label: 'Ends', kind: 'timestamp' },
        { field: 'review', label: 'Review', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      { id: 'lift', label: 'Lift restriction', endpoint: 'adminLiftRestriction', confirm: true },
    ],
  },
];
