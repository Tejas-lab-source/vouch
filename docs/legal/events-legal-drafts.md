# Events — legal drafts

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed by Phase 23, so nobody is asked to accept this text. The
> feature stays off in production (`events.v1`, `events.private_venues`, `events.trips` off) until the owner confirms a
> lawyer has reviewed every section here and the in-app tips. Items in **[square brackets]** are for the lawyer to
> decide or confirm. The Host Agreement is versioned: the version a host accepts is stored with their application.

## A. Host Agreement (version `2026-12-draft`)

1. **Who may host.** You are a verified student (or an organisation Vouch has verified), your phone is verified, you
   passed the face check, your account is at least [30] days old and in good standing.
2. **What you host.** Only the categories you were approved for. No sexual services, no gambling, no illegal drugs,
   no events that exclude people on grounds the law forbids [lawyer: confirm women-only wording].
3. **Alcohol.** [Lawyer: state the rules per state.] An event with alcohol must state a minimum age of at least 18 and
   must follow the law of the place. Never serve anyone under the legal age. Never pressure anyone to drink.
4. **Safety.** You are responsible for the safety of your guests at your event. Tell guests the rules before the
   event. Do not film guests without consent. Stop the event if it becomes unsafe and call emergency services.
5. **Money.** Vouch does not process, hold or refund payments. Any payment is between you and your guests, outside
   the app. Only verified organisers may ask for payment in advance, only for trips. [Lawyer: consumer-protection and
   tax wording.]
6. **Private venues.** The exact address is shared only with guests you approved, shortly before the start. You may
   not share other guests' details. You may not publish the address elsewhere.
7. **Our rights.** We may review, refuse, pause or cancel an event or restrict your hosting if we think guests are at
   risk, if reports against you are upheld or if ratings fall below our threshold. We may cooperate with lawful
   requests of authorities. [Lawyer: liability, indemnity and governing law.]
8. **Ratings.** Guests may rate you. You see your average only. Reports and "felt unsafe" ratings are reviewed by staff.

## B. Code of conduct for guests

Respect the host's rules and other guests. No harassment, no unwanted touching, no recording without consent, no
pressure to drink or to stay. Tell a friend where you are going, arrange your own way home, keep your drink with you.
Leave if anything feels wrong and report it in the app. Hosts may remove guests. No-shows may be marked by hosts and
are never shown to other people.

## C. Privacy notice section (Events)

- **What we collect:** your host application (bio, categories, agreement version and time, organisation details and an
  optional document image, kept sealed, seen only by staff reviewing it and deleted [30] days after the decision), events you create (title, description, rules, time, area and city, capacity, cost),
  your requests to join and the host's decision, whether you attended (marked by the host), your ratings and tags,
  reports, and a log of who opened a private address and when.
- **The private address:** encrypted when stored. It is shown only to the host and guests the host approved, from
  [3] hours before the start until [6] hours after the end. It never appears in notifications, the feed, links or logs,
  and is erased [48] hours after the event ends.
- **Who sees you:** the number of verified students going is public. Who is going is shown only to the host and
  approved guests; you may choose "Hide me" (you still count). Hosts see the cards of people who asked to join.
- **No payments, no location:** Vouch does not handle payments. Events use area and city only: no GPS, no distance.
- **Safety:** we review events, hosts and reports. We may keep ratings, reports and the address access log after the
  event for safety and legal reasons. Account deletion cancels your upcoming hosted events and erases your personal
  event data; ratings stay without your name. [Lawyer: retention periods, lawful basis, DPDP notice wording.]
- **Your choices:** hide event cards from your feed (Settings → Events); cancel a request or your place at any time.

## D. Terms of use additions

Events are organised by students, not by Vouch. Vouch is not the organiser, does not control venues and does not
guarantee anyone's conduct or safety [lawyer: intermediary wording]. Do not rely on Vouch for payments. Use the
report button for any problem. [Lawyer: disclaimers, jurisdiction.]

## E. In-app text to review

The safety tips shown before asking to join a high-risk event (`events.tips.*`), the payment notice
(`EVENT_PAYMENT_NOTICE`), the agreement checkbox text (`events.apply.agreement*`) and the Hindi strings in
`packages/i18n/src/hi-events.js` (NEEDS REVIEW by a native speaker, like all Hindi).
