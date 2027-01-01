// @ts-check

/**
 * Ports of the identity module: what its use cases need from outside. Adapters implement them;
 * use-case tests pass in-memory fakes.
 */

/**
 * @typedef {object} UserRecord
 * @property {string} id
 * @property {string} publicId
 * @property {string} collegeId
 * @property {'pending' | 'pending_review' | 'active' | 'banned' | 'deleted'} status
 * @property {string} birthDate  `YYYY-MM-DD`
 * @property {number | null} gradYear
 * @property {Date} createdAt
 * @property {Date | null} deletedAt
 * @property {string | null} [campusId]  Phase 26: null until chosen (multi-campus colleges).
 * @property {string | null} [inviteCodeId]  The invite code that admitted the account (Phase 15).
 * @property {Date | null} [faceUpgradedAt]  Phase 30: a face account whose student ID was approved.
 * @property {'college_email' | 'id_card' | 'face'} [verificationMethod]  How the account proved it is a student (Phase 15A); `face` (Phase 30) is not yet a verified student.
 * @property {'ok' | 'due_soon' | 'lapsed'} [graduationStatus]  Phase 15A (ADR 0038).
 * @property {Buffer | null} [emailEnc]  The email, sealed (ADR 0030); null until the next sign-in for older accounts.
 */

/**
 * Why sessions were revoked (`identity.auth_sessions.revoked_reason`, ADR 0031).
 * @typedef {'signed_out' | 'signed_in_elsewhere' | 'device_removed' | 'reuse_detected' | 'banned' | 'deleted' | 'security' | 'reverify'} RevokeReason
 */

/**
 * @typedef {object} SessionRecord
 * @property {string} id
 * @property {string} userId
 * @property {string} deviceId
 * @property {string} familyId
 * @property {string | null} replacedBy
 * @property {Date} expiresAt
 * @property {Date | null} revokedAt
 * @property {RevokeReason | 'rotated' | null} [revokedReason]
 */

/**
 * @typedef {object} DeviceRecord
 * @property {string} id
 * @property {string} userId
 * @property {'ios' | 'android' | 'web'} platform
 * @property {string | null} appVersion
 * @property {Date} createdAt
 * @property {Date} lastSeenAt
 * @property {Date | null} revokedAt
 */

/**
 * Stores bound to one transaction (as `vouch_identity`).
 * @typedef {object} IdentityStores
 * @property {{
 *   findByEmailHmac(emailHmac: Buffer): Promise<UserRecord | null>,
 *   findById(id: string): Promise<UserRecord | null>,
 *   findManyByIds(ids: readonly string[]): Promise<UserRecord[]>,
 *   findManyByPublicIds(publicIds: readonly string[]): Promise<UserRecord[]>,
 *   insert(user: { id: string, publicId: string, collegeId: string, emailHmac: Buffer, status: 'active' | 'pending_review', birthDate: string, gradYear: number | null, createdAt: Date, inviteCodeId?: string | null, verificationMethod?: 'college_email' | 'id_card' | 'face', emailEnc?: Buffer | null }): Promise<void>,
 *   setEmailEnc(id: string, emailEnc: Buffer): Promise<void>,
 *   setSecurityReverify(id: string, at: Date): Promise<void>,
 *   findByPhoneHmac(phoneHmac: Buffer): Promise<UserRecord | null>,
 *   setPhone(id: string, phone: { phoneHmac: Buffer, phoneEnc: Buffer, at: Date }): Promise<void>,
 *   setGraduation(id: string, graduation: { gradYear: number | null, status: 'ok' | 'due_soon' | 'lapsed', verifiedAt: Date | null }): Promise<void>,
 *   graduationCandidates(now: Date, rules: { date: string, reminderDays: number }, limit: number): Promise<UserRecord[]>,
 *   deletedBefore(cutoff: Date, limit: number): Promise<UserRecord[]>,
 *   markDeleted(id: string, at: Date, retainUntil?: Date | null): Promise<void>,
 *   setErasureDeferred(id: string, at: Date | null): Promise<void>,
 *   setStatus(id: string, status: UserRecord['status']): Promise<void>,
 *   confirmStudent(id: string, collegeId: string): Promise<void>,
 * }} users
 * @property {{
 *   insert(session: { id: string, userId: string, deviceId: string, familyId: string, tokenHash: Buffer, createdAt: Date, expiresAt: Date }): Promise<void>,
 *   findByTokenHashForUpdate(tokenHash: Buffer): Promise<SessionRecord | null>,
 *   findById(id: string): Promise<SessionRecord | null>,
 *   findByIdForUpdate(id: string): Promise<SessionRecord | null>,
 *   isLive(id: string, userId: string): Promise<boolean>,
 *   liveness(id: string, userId: string): Promise<{ live: boolean, reason: RevokeReason | 'rotated' | null }>,
 *   markRotated(id: string, replacedBy: string, at: Date): Promise<void>,
 *   revokeFamily(familyId: string, at: Date, reason: RevokeReason): Promise<string[]>,
 *   revokeAllForUser(userId: string, at: Date, reason: RevokeReason): Promise<string[]>,
 *   revokeAllForDevice(deviceId: string, at: Date, reason: RevokeReason): Promise<string[]>,
 *   revokeOlderFamilies(userId: string, currentFamilyId: string, keep: number, at: Date, reason: RevokeReason): Promise<string[]>,
 * }} sessions
 * @property {{
 *   insert(device: { id: string, userId: string, platform: DeviceRecord['platform'], appVersion: string | null, at: Date, installHash?: Buffer | null }): Promise<void>,
 *   findByInstall(userId: string, installHash: Buffer): Promise<DeviceRecord | null>,
 *   hasAny(userId: string): Promise<boolean>,
 *   listActive(userId: string): Promise<DeviceRecord[]>,
 *   findForUser(id: string, userId: string): Promise<DeviceRecord | null>,
 *   revoke(id: string, at: Date): Promise<void>,
 *   setPushToken(id: string, pushToken: string, platform: DeviceRecord['platform'], at: Date): Promise<void>,
 *   touch(id: string, at: Date): Promise<void>,
 *   pushTokensOf(userId: string): Promise<string[]>,
 *   clearPushToken(pushToken: string): Promise<number>,
 * }} devices
 * @property {{
 *   insert(ban: { banId: string, emailHmac: Buffer, expiresAt: Date | null }): Promise<void>,
 *   removeByBan(banId: string): Promise<void>,
 *   isBanned(emailHmac: Buffer, now: Date): Promise<boolean>,
 * }} bannedEmails
 * @property {{
 *   findByUser(userId: string): Promise<{ userId: string, emailHmac: Buffer, phoneHmac: Buffer | null, deletedAt: Date } | null>,
 * }} deletedAccounts  The email HMAC of each deleted account (its email is free to sign up again).
 * @property {{
 *   insert(ban: { banId: string, phoneHmac: Buffer, expiresAt: Date | null }): Promise<void>,
 *   removeByBan(banId: string): Promise<void>,
 *   isBanned(phoneHmac: Buffer, now: Date): Promise<boolean>,
 * }} bannedPhones  Phase 15A: ban evasion by phone.
 * @property {{
 *   insert(code: { id: string, codeHash: Buffer, collegeId: string, label: string, maxUses: number | null, expiresAt: Date | null, at: Date }): Promise<void>,
 *   findUsable(codeHash: Buffer, collegeId: string, now: Date): Promise<string | null>,
 *   redeem(codeHash: Buffer, collegeId: string, now: Date): Promise<string | null>,
 * }} inviteCodes  Invite codes (Phase 15): `redeem` counts one use atomically, or returns null.
 * @property {{
 *   insert(consent: { id: string, userId: string, noticeVersion: string, purposes: string[], at: Date, textVersion?: string | null }): Promise<void>,
 *   listForUser(userId: string): Promise<{ noticeVersion: string, purposes: string[], grantedAt: Date, withdrawnAt: Date | null, textVersion: string | null }[]>,
 *   withdrawPurpose(userId: string, purpose: string, at: Date, newId: () => string): Promise<number>,
 * }} consents
 * @property {{
 *   insert(hold: { id: string, userId: string, reason: string, reference: string | null, placedBy: string, at: Date }): Promise<void>,
 *   active(userId: string): Promise<{ id: string, userId: string, reason: string, reference: string | null, placedBy: string, placedAt: Date }[]>,
 *   release(id: string, releasedBy: string, at: Date): Promise<string | null>,
 * }} legalHolds  Legal holds (Phase 15A, ADR 0036): erasure waits while one is active.
 * @property {{
 *   find(userId: string): Promise<{ userId: string, emailEnc: Buffer | null, phoneEnc: Buffer | null, deletedAt: Date, purgeAfter: Date } | null>,
 *   purge(now: Date): Promise<number>,
 * }} retainedContacts  Encrypted contact data of deleted accounts, for LEGAL_RETENTION_DAYS.
 * @property {{ log(entry: { subjectId: string, kind: string, purpose: string, actorType: 'system' | 'staff', actorId?: string | null, reference?: string, at: Date }): Promise<void> }} piiAccess
 * @property {{
 *   insert(action: { id: string, userId: string, kind: 'not_me', tokenHash: Buffer, deviceId: string | null, at: Date, expiresAt: Date }): Promise<void>,
 *   findByTokenHashForUpdate(tokenHash: Buffer): Promise<{ id: string, userId: string, kind: 'not_me', deviceId: string | null, expiresAt: Date, usedAt: Date | null } | null>,
 *   markUsed(id: string, at: Date): Promise<void>,
 * }} securityActions  Single-use "this wasn't me" links (Phase 15A); only token hashes are stored.
 * @property {{
 *   insert(token: { tokenHash: Buffer, userId: string, at: Date, expiresAt: Date }): Promise<void>,
 *   resolve(tokenHash: Buffer, now: Date): Promise<string | null>,
 *   purge(before: Date): Promise<number>,
 * }} appealTokens  Appeal-only tokens for banned accounts (Phase 15A, ADR 0035).
 * @property {CampusStores} campus  Phase 26: campuses, the student's campus and change requests.
 * @property {{
 *   upsert(w: { emailHmac: Buffer, emailEnc: Buffer, domain: string, marketing: boolean, consentVersion: string, removeHash: Buffer, at: Date }): Promise<void>,
 *   remove(emailHmac: Buffer, removeHash: Buffer): Promise<number>,
 * }} waitlist  Phase 33, Stage 6: email only, sealed, with consent (launch.waitlist.v1).
 */

/**
 * @typedef {{ id: string, collegeId: string, name: string, slug: string }} CampusRow
 * @typedef {{ id: string, userId: string, fromCampusId: string | null, toCampusId: string, reason: string, status: 'pending' | 'approved' | 'rejected' | 'cancelled', reviewedBy: string | null, reviewedAt: Date | null, note: string | null, createdAt: Date }} CampusRequestRow
 * @typedef {object} CampusStores
 * @property {(userId: string) => Promise<{ collegeId: string, campusId: string | null, collegeName: string, collegeShortName: string | null, clusterId: string, clusterName: string | null } | null>} contextOf
 * @property {(collegeIds: readonly string[]) => Promise<CampusRow[]>} campusesOf
 * @property {(userId: string, campusId: string) => Promise<boolean>} setIfUnset  True when it was unset and is now set.
 * @property {(userId: string, campusId: string) => Promise<void>} set
 * @property {(userId: string) => Promise<CampusRequestRow | null>} pendingOf
 * @property {(row: { id: string, userId: string, fromCampusId: string | null, toCampusId: string, reason: string, at: Date }) => Promise<void>} insertRequest
 * @property {(userId: string, at: Date) => Promise<boolean>} cancelPending
 * @property {(id: string) => Promise<CampusRequestRow | null>} requestForUpdate
 * @property {(id: string, decision: { status: 'approved' | 'rejected', staffId: string, note: string | null, at: Date }) => Promise<void>} decide
 * @property {(status: 'pending' | 'approved' | 'rejected', page: { limit: number, cursor: { at: Date, id: string } | null }) => Promise<CampusRequestRow[]>} listRequests
 * @property {(userId: string, since: Date) => Promise<number>} requestsSince
 */

/**
 * @typedef {object} OtpRecord
 * @property {string} codeHash
 * @property {number} attempts
 */

/**
 * Hashed one-time codes in Redis (`identity:otp:{emailHmac}`, 10-minute TTL).
 * Every method throws when Redis is unavailable.
 * @typedef {object} OtpStore
 * @property {(key: string, codeHash: string, ttlMs: number) => Promise<void>} save  Replaces any previous code.
 * @property {(key: string) => Promise<OtpRecord | null>} get
 * @property {(key: string) => Promise<number>} addFailedAttempt  Returns the attempt count after this one.
 * @property {(key: string) => Promise<boolean>} consume  True for exactly one caller.
 */

/**
 * @typedef {object} College
 * @property {string} id
 * @property {string} clusterId
 * @property {string[]} emailDomains
 * @property {string} [name]  Phase 24 (D8): shown read-only at sign-up.
 * @property {string | null} [shortName]
 */

/**
 * @typedef {object} IdentityCrypto
 * @property {(address: string) => Buffer} hmacEmail  HMAC-SHA256 with the server secret.
 * @property {(emailHmac: Buffer, code: string) => string} hashCode
 * @property {(token: string) => Buffer} hashToken  SHA-256 of a refresh token or a normalised invite code.
 * @property {(text: string) => string} sha256Hex  Phase 30: SHA-256 (hex) of a sign-up ticket or device id.
 * @property {(a: string, b: string) => boolean} safeEqual  Constant-time comparison.
 * @property {() => string} randomCode  6 digits from `crypto.randomInt`.
 * @property {() => string} randomToken  32 random bytes, base64url.
 * @property {() => string} randomPublicId  16 random bytes, base64url (22 characters).
 * @property {(e164: string) => Buffer} hmacPhone  HMAC-SHA256 with PHONE_HMAC_SECRET (Phase 15A).
 * @property {(userId: string, installId: string) => Buffer} hmacInstall  Keyed hash of a client installation id, per user (ADR 0031).
 */

/**
 * @typedef {object} TokenIssuer
 * @property {(claims: { userId: string, sessionId: string, familyId?: string, pendingReview?: boolean, studentVerified?: boolean }) => Promise<{ token: string, expiresAt: Date }>} issueAccessToken
 */

/**
 * @typedef {object} EmailProvider
 * @property {(message: { to: string, code: string, emailHmac: Buffer }) => Promise<void>} sendOtp
 * @property {(message: { to: string, emailHmac: Buffer, platform: string, at: Date, notMeUrl: string }) => Promise<void>} [sendLoginAlert]
 *   A new-device sign-in (Phase 15A). The link signs out everywhere.
 * @property {(message: { to: string, subject: string, text: string }) => Promise<void>} [sendNotice]
 *   A plain notice (Phase 15A, ADR 0037: grievance acknowledgements and outcomes).
 */

/**
 * SMS for phone codes (Phase 15A, ADR 0039): the dev console, or MSG91 with the owner's DLT
 * registration. A provider without its own DLT registration (for example Firebase Phone Auth)
 * would sit behind the same port.
 * @typedef {object} SmsSender
 * @property {string} name
 * @property {(message: { to: string, code: string }) => Promise<void>} sendOtp  `to` is E.164.
 */

/**
 * @typedef {object} CaptchaVerifier
 * @property {(token: string, ip: string) => Promise<boolean>} verify
 */

/**
 * @typedef {object} IdentityLimits
 * @property {number} otpEmail15m
 * @property {number} otpEmailDay
 * @property {number} otpIpHour
 * @property {number} otpDeviceHour
 * @property {number} verifyIp15m
 * @property {number} refreshSessionHour
 * @property {number} refreshReuseGraceMs  A rotated token may be retried this long (ADR 0011).
 * @property {number} phoneOtpHour  SMS codes per number per hour (Phase 15A).
 * @property {number} phoneOtpDay  SMS codes per number, and per account, per day.
 * @property {number} smsDailyCap  All SMS per day; past it, sending fails closed.
 * @property {number} [signupPhoneIpHour]  Phase 30: sign-up SMS codes per IP per hour.
 * @property {number} [signupPhoneDeviceHour]  Phase 30: sign-up SMS codes per device per hour.
 * @property {number} [faceSignupDeviceDay]  Phase 31: face sign-ups without a phone, per device per day.
 * @property {number} [faceSignupIpDay]  Phase 31: face sign-ups without a phone, per IP per day.
 */

/**
 * Phase 30 (ADR 0138): a phone verified before the account exists. Only the ticket's SHA-256 is
 * the key; the number is sealed with the PII key.
 * @typedef {object} SignupTicket
 * @property {string} phoneHmac  hex
 * @property {string} phoneEnc  base64 of the sealed E.164 number
 * @property {string} deviceHash  hex SHA-256 of the device id the phone was verified on
 * @property {string} createdAt  ISO
 */

/**
 * Phase 30: sign-up tickets in Redis (`identity:signup:{sha256}`). Every method throws when
 * Redis is unavailable (callers fail closed).
 * @typedef {object} SignupTicketStore
 * @property {(hash: string, ticket: SignupTicket, ttlMs: number) => Promise<void>} save
 * @property {(hash: string) => Promise<SignupTicket | null>} peek  Reads without using it up.
 * @property {(hash: string) => Promise<SignupTicket | null>} claim  Atomic: one caller gets it.
 * @property {(hash: string, ticket: SignupTicket, ttlMs: number) => Promise<void>} restore  Puts a claimed ticket back (only when account creation failed before commit).
 */

/**
 * Everything the identity use cases receive.
 * @typedef {object} IdentityDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<IdentityStores>} uow
 * @property {<T>(fn: (stores: IdentityStores) => Promise<T>) => Promise<T>} read  Read-only transaction.
 * @property {OtpStore} otpStore
 * @property {{ all: () => Promise<College[]> }} colleges
 * @property {IdentityCrypto} crypto
 * @property {TokenIssuer} tokens
 * @property {EmailProvider} email
 * @property {CaptchaVerifier} captcha
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} rateLimiter
 * @property {IdentityLimits} limits
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {string} privacyNoticeVersion
 * @property {boolean} idCardFallback  Sign-up with any email plus a reviewed student ID (Phase 10).
 * @property {SignupTicketStore} [signupTickets]  Phase 30: phone-first sign-up tickets.
 * @property {number} [signupTicketTtlMs]  Phase 30: how long a sign-up ticket lives.
 * @property {(subject?: object) => Promise<{ available: boolean, phoneRequired?: boolean }>} [faceSignup]  Phase 30: the combined face sign-up check (ADR 0138). Phase 31 (ADR 0144): `phoneRequired` false = no phone step.
 * @property {(subject: { userId: string, collegeId: string }) => Promise<boolean>} [collegeHubOn]  Phase 26: the `college_hub.v1` flag.
 * @property {(collegeId: string) => Promise<boolean>} inviteOnly  Whether new sign-ups at this college need an invite code (the `beta.invite_only` flag, Phase 15).
 * @property {Map<string, (userId: string) => Promise<Record<string, unknown>>>} exporters
 * @property {SmsSender} sms  Phase 15A (ADR 0039).
 * @property {number} appealTokenTtlMs  APPEAL_TOKEN_TTL_MINUTES (ADR 0035).
 * @property {number} [legalRetentionMs]  LEGAL_RETENTION_DAYS (Phase 15A, ADR 0036).
 * @property {Revocations} revocations  Announces committed revocations to every process (ADR 0031).
 * @property {number} sessionsMax  Sign-ins a user may have at once (`SESSIONS_MAX`, default 1).
 * @property {{ seal: (plaintext: string, aad: string) => Buffer, open: (sealed: Buffer, aad: string) => Buffer }} pii  Seals contact data (ADR 0030). Identity never decrypts it in the sign-in path; `open` is for login alerts and lawful requests (logged).
 * @property {{ enabled: boolean, webAppUrl: string, linkTtlMs: number }} loginAlerts
 * @property {{ warn: (obj: object, msg: string) => void }} [logger]
 * @property {{ setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void }} [metrics]  Phase 15A alert gauges.
 * @property {{ date: string, reminderDays: number, requireAtSignup: boolean }} graduation  ADR 0038.
 */

/**
 * Called after a revocation commits: writes the Redis revocation markers and ends the
 * revoked sign-ins' sockets. Never throws (a failure is logged; Postgres still refuses).
 * @typedef {object} Revocations
 * @property {(familyIds: readonly string[], reason: RevokeReason) => Promise<void>} announce
 */

/**
 * @typedef {object} UserRecordWithEmail
 * @property {Buffer} emailHmac
 */

export {};
