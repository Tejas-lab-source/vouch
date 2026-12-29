// @ts-check
/**
 * The visibility and eligibility policy (Phase 27, ADR 0131): who may see whom, on every
 * surface, in one place. Pure: callers collect the facts (from SQL, Redis or a request) and ask.
 *
 * The SQL that pre-filters large sets (the deck's candidate query and read check, Radar's and
 * Search's eligibility query, the events list) applies the same rules for speed; the equivalence
 * matrix tests (`apps/api/test/modules/phase27/visibility-*.test.js`) check that each surface
 * gives exactly what this policy says. docs/privacy/visibility-model.md explains the model.
 *
 * Rules shared by every list surface: nobody sees themself; the viewer must be active; the
 * target must be active (account active, profile complete and not hidden); no block in either
 * direction; the target is not banned. Surfaces then add their own rules.
 *
 * @typedef {'my_college' | 'all_colleges'} CollegeSetting
 * @typedef {{ collegeId?: string, collegeFilter?: CollegeSetting, collegeVisibility?: CollegeSetting, onlyMyCollege?: boolean, clusterId?: string, discoveryClusterId?: string | null, studentVerified?: boolean, verifiedStudentsOnly?: boolean, faceNoticeSeen?: boolean }} CollegePerson
 *   Phase 30 (ADR 0139): `studentVerified` (absent = a record from an older source, a student),
 *   `verifiedStudentsOnly` ("Only show verified students", both ways) and `faceNoticeSeen` (the
 *   one-time notice about face-verified accounts).
 * @typedef {{ gender: number, interestedIn: readonly number[], age: number, minAge: number, maxAge: number }} Preferences
 * @typedef {'public' | 'private'} VisibilityMode
 * @typedef {'full' | 'preview' | 'none'} ProfileView
 * @typedef {'nobody' | 'my_college' | 'all_colleges'} Discoverability
 * @typedef {'off' | 'matches_only' | 'all_students'} RadarVisibility
 * @typedef {'deck' | 'deck_read' | 'cold_deck' | 'eligible' | 'radar' | 'search'} Surface
 *
 * @typedef {object} Facts
 * @property {CollegePerson & Preferences} viewer
 * @property {CollegePerson & Preferences} target
 * @property {boolean} [self]
 * @property {boolean} viewerActive  Account active, profile complete (not pending or hidden).
 * @property {boolean} targetActive
 * @property {boolean} blocked  A block in either direction.
 * @property {boolean} targetBanned  An active (unexpired, not lifted) ban.
 * @property {boolean} [sameCluster]  Deck: the viewer's effective (visiting) cluster; Radar and
 *   Search: the viewer's home cluster.
 * @property {boolean} [matched]  An active match.
 * @property {boolean} [viewerSwiped]  The viewer already swiped the target.
 * @property {boolean} [targetPassedViewer]  The target swiped the viewer and it was not a like.
 * @property {boolean} [dealbreakerConflict]  Either side fails the other's dealbreakers.
 * @property {boolean} [targetRestricted]  A feature restriction on this surface (Radar, Search).
 * @property {{ viewer?: string | null, target?: string | null }} [radar]  Radar visibility settings.
 * @property {{ discoverability?: string | null, crossCollege?: boolean }} [search]  The
 *   target's discoverability and the `search.cross_college` flag.
 *
 * @typedef {{ visible: boolean, reason: string | null }} Decision
 */

// ---- Primitives ----------------------------------------------------------------------------

/**
 * Whether two people want each other: each one's gender is in the other's interests, and each
 * one's age is in the other's range.
 * @param {Preferences} a @param {Preferences} b
 */
export function mutuallyInterested(a, b) {
  const wants = (/** @type {Preferences} */ x, /** @type {Preferences} */ y) =>
    x.interestedIn.includes(y.gender) && y.age >= x.minAge && y.age <= x.maxAge;
  return wants(a, b) && wants(b, a);
}

/**
 * A person's college visibility (who may see me), falling back to the deprecated
 * `onlyMyCollege` for a record built by an older source (Phase 24, ADR 0115).
 * @param {CollegePerson} person
 * @returns {CollegeSetting}
 */
export function visibilityOf(person) {
  if (person.collegeVisibility) return person.collegeVisibility;
  return person.onlyMyCollege ? 'my_college' : 'all_colleges';
}

/**
 * Whether the viewer sees only their own college. Locked on when their own visibility is
 * `my_college` (D14); otherwise their filter, which only applies in their home cluster.
 * @param {CollegePerson} viewer
 */
export function ownCollegeOnly(viewer) {
  if (visibilityOf(viewer) === 'my_college') return true;
  const filter = viewer.collegeFilter ?? (viewer.onlyMyCollege ? 'my_college' : 'all_colleges');
  const atHome = !viewer.discoveryClusterId || viewer.discoveryClusterId === viewer.clusterId;
  return filter === 'my_college' && atHome;
}

/**
 * Phase 30 (ADR 0139, owner decision 1, corrections A3 and A4): the rules about face-verified
 * (not yet student-verified) accounts.
 * - "Only show verified students" works both ways: a viewer with it on sees only verified
 *   students, and a person with it on is shown only to verified students. Off by default.
 * - A verified student sees no face account until they have seen the one-time notice.
 * - A claimed college never satisfies a college restriction: "only my college" (filter or
 *   visibility) needs both people to be verified students.
 * A record without `studentVerified` (an older source) counts as a verified student.
 * @param {CollegePerson} viewer @param {CollegePerson} candidate
 */
export function studentRulesAllow(viewer, candidate) {
  const viewerVerified = viewer.studentVerified !== false;
  const candidateVerified = candidate.studentVerified !== false;
  if (!candidateVerified) {
    if (viewer.verifiedStudentsOnly) return false;
    if (viewerVerified && !viewer.faceNoticeSeen) return false;
  }
  if (candidate.verifiedStudentsOnly && !viewerVerified) return false;
  if (!(viewerVerified && candidateVerified)) {
    if (ownCollegeOnly(viewer) || visibilityOf(candidate) === 'my_college') return false;
  }
  return true;
}

/**
 * Whether `candidate` may be shown to `viewer` under the college rules (both sides).
 * @param {CollegePerson} viewer @param {CollegePerson} candidate
 */
export function collegeAllowed(viewer, candidate) {
  if (!studentRulesAllow(viewer, candidate)) return false;
  if (candidate.collegeId === viewer.collegeId) return true;
  if (ownCollegeOnly(viewer)) return false;
  return visibilityOf(candidate) === 'all_colleges';
}

/**
 * Whether a person with this Radar visibility lets the other see them (ADR 0067).
 * @param {string | null | undefined} visibility @param {boolean} matched
 */
export const radarAllows = (visibility, matched) =>
  visibility === 'all_students' || (visibility === 'matches_only' && matched);

/**
 * Whether a person can be found by name in Search (ADR 0088): opt-in, classmates for
 * `my_college`, other colleges of the cluster only for `all_colleges` with cross-college search
 * on. No choice yet means not findable.
 * @param {{ discoverability?: string | null, sameCollege: boolean, crossCollege: boolean }} facts
 */
export function searchDiscoverable({ discoverability, sameCollege, crossCollege }) {
  if (discoverability !== 'my_college' && discoverability !== 'all_colleges') return false;
  return sameCollege || (discoverability === 'all_colleges' && crossCollege);
}

/**
 * How much of a profile a viewer sees (ADR 0083). Self is full; an inactive profile, a banned
 * person or a block pair is none (existing rules win); a public profile is full; a private (or
 * not-yet-chosen) profile is full only to an active match, preview to everyone else.
 * @param {{ self: boolean, active: boolean, banned: boolean, blocked: boolean, matched: boolean, mode: VisibilityMode | null }} facts
 * @returns {ProfileView}
 */
export function profileView({ self, active, banned, blocked, matched, mode }) {
  if (self) return 'full';
  if (!active || banned || blocked) return 'none';
  if (mode === 'public') return 'full';
  return matched ? 'full' : 'preview';
}

/**
 * Whether a viewer may see an event (ADR 0108). Hosts always see their own; approved attendees
 * see it while live, ended or cancelled; everyone else needs a live or ended event, an open tier,
 * the right college for a `my_college` event, a woman viewer for a women-only one, and no block
 * or ban with the host. Facts not needed for the answer may be left out (`woman` is only read
 * for a women-only event).
 * @param {{ isHost: boolean, tierOn: boolean, join?: string | null, status: string, audience: string, sameCollege: boolean, womenOnly: boolean, woman?: boolean, blocked: boolean, hostBanned: boolean }} facts
 */
export function eventVisible(facts) {
  if (facts.isHost) return true;
  if (!facts.tierOn) return false;
  if (facts.join === 'approved') return ['live', 'ended', 'cancelled'].includes(facts.status);
  if (facts.status !== 'live' && facts.status !== 'ended') return false;
  if (facts.audience === 'my_college' && !facts.sameCollege) return false;
  if (facts.womenOnly && !facts.woman) return false;
  return !facts.blocked && !facts.hostBanned;
}

// ---- Composition ---------------------------------------------------------------------------

/** @param {string} reason @returns {Decision} */
const hidden = (reason) => ({ visible: false, reason });
/** @type {Decision} */
const SHOWN = Object.freeze({ visible: true, reason: null });

/**
 * The rules every list surface shares, in order.
 * @param {Facts} f
 * @returns {Decision | null}  A refusal, or null when they all pass.
 */
function baseRules(f) {
  if (f.self) return hidden('self');
  if (!f.viewerActive) return hidden('viewer_inactive');
  if (!f.targetActive) return hidden('target_inactive');
  if (!f.sameCluster) return hidden('other_cluster');
  if (f.blocked) return hidden('blocked');
  if (f.targetBanned) return hidden('banned');
  return null;
}

/**
 * The shared read-time eligibility of Radar and Search (ADR 0067): the base rules with the home
 * college rule, "not already seen" unless exempt (an active match; for Search also anyone the
 * viewer swiped), mutual preferences and dealbreakers.
 * @param {Facts} f @param {boolean} seenExempt
 * @returns {Decision}
 */
function eligibleNow(f, seenExempt) {
  const base = baseRules(f);
  if (base) return base;
  if (!collegeAllowed({ ...f.viewer, discoveryClusterId: null }, f.target)) {
    return hidden('college');
  }
  if (!seenExempt && (f.viewerSwiped || f.targetPassedViewer)) return hidden('seen');
  if (!mutuallyInterested(f.viewer, f.target)) return hidden('preferences');
  if (f.dealbreakerConflict) return hidden('dealbreaker');
  return SHOWN;
}

/**
 * Whether `target` may appear to `viewer` on `surface`, with the first rule that refused.
 *
 * - `deck`: building a deck — base rules (effective cluster, so visiting counts), not swiped,
 *   mutual preferences, college rules, dealbreakers.
 * - `deck_read`: serving a built deck — base rules, college rules, not swiped. Preferences and
 *   dealbreakers were applied at build time; a settings change rebuilds the deck.
 * - `cold_deck`: the instant deck before the first build — base rules, not swiped, mutual
 *   preferences, college rules (no dealbreakers: the full build replaces it within seconds).
 * - `eligible`: Radar's and Search's shared check (see `eligibleNow`), no exemption.
 * - `radar`: no Radar restriction, both people's Radar visibility allow it, then `eligible`
 *   with active matches exempt from "seen". Live-session state (a hidden place, a frozen
 *   session, a missing cell) is Radar's own and is checked before this.
 * - `search`: discoverable, no Search restriction, never someone who passed the viewer, then
 *   `eligible` with matches and people the viewer swiped exempt from "seen".
 * @param {Surface} surface @param {Facts} f
 * @returns {Decision}
 */
export function decideVisibility(surface, f) {
  switch (surface) {
    case 'deck': {
      const base = baseRules(f);
      if (base) return base;
      if (f.viewerSwiped) return hidden('seen');
      if (!mutuallyInterested(f.viewer, f.target)) return hidden('preferences');
      if (!collegeAllowed(f.viewer, f.target)) return hidden('college');
      if (f.dealbreakerConflict) return hidden('dealbreaker');
      return SHOWN;
    }
    case 'deck_read': {
      const base = baseRules(f);
      if (base) return base;
      if (!collegeAllowed(f.viewer, f.target)) return hidden('college');
      if (f.viewerSwiped) return hidden('seen');
      return SHOWN;
    }
    case 'cold_deck': {
      const base = baseRules(f);
      if (base) return base;
      if (!mutuallyInterested(f.viewer, f.target)) return hidden('preferences');
      if (!collegeAllowed(f.viewer, f.target)) return hidden('college');
      if (f.viewerSwiped) return hidden('seen');
      return SHOWN;
    }
    case 'eligible':
      return eligibleNow(f, false);
    case 'radar': {
      if (f.self) return hidden('self');
      if (f.targetRestricted) return hidden('restricted');
      const matched = f.matched === true;
      if (!radarAllows(f.radar?.viewer, matched)) return hidden('radar_viewer_setting');
      if (!radarAllows(f.radar?.target, matched)) return hidden('radar_target_setting');
      return eligibleNow(f, matched);
    }
    case 'search': {
      if (f.self) return hidden('self');
      if (!f.viewerActive) return hidden('viewer_inactive');
      const sameCollege = f.target.collegeId === f.viewer.collegeId;
      if (
        !searchDiscoverable({
          discoverability: f.search?.discoverability,
          sameCollege,
          crossCollege: f.search?.crossCollege === true,
        })
      ) {
        return hidden('not_discoverable');
      }
      if (f.targetRestricted) return hidden('restricted');
      if (f.targetPassedViewer) return hidden('passed');
      return eligibleNow(f, f.matched === true || f.viewerSwiped === true);
    }
    default:
      throw new Error(`unknown surface: ${String(surface)}`);
  }
}
