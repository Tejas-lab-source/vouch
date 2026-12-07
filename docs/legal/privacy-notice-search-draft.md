# People Search — privacy notice section (DRAFT)

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed by Phase 21, so nobody is asked to accept this text.
> The feature stays off in production (`search.v1` and `search.cross_college` off, `SEARCH_ENABLED=false`) until the
> owner confirms a lawyer has reviewed this section and the in-app help text. Items in **[square brackets]** are for
> the lawyer to decide or confirm.

## 1. What this is

**Search** lets a verified student look for a specific person by **first name** and filters (college, graduation year,
course, age range, interests, home state). You decide whether other people can find you.

## 2. Who can find you

You choose, in onboarding and any time in **Settings → Privacy → Who can find me in Search**:

- **Nobody:** you never appear in anyone's search. **This is the starting point for everyone**; people who joined
  before Search existed are set to Nobody and asked once.
- **My college:** verified students of your college can find you.
- **All colleges:** verified students of other colleges can find you, once cross-college search is switched on.

The choice takes effect immediately. People you blocked, people you passed and people who blocked you never find you.
Whether you are private or public still applies: someone who finds you sees your **preview card** only, if your profile
is private. Search matches only on details that person could already see on your card; it never matches on details you
chose to hide.

## 3. What we keep about searches

- **We do not keep what anyone types.** We keep, for **30 days**, a keyed hash of the _shape_ of a search (which
  filters were used, not their values), how many filters it used, whether a name was used, the time, and **at most
  three** people a narrow search resolved to. This is used only to spot stalking or scraping and to enforce limits.
  **[confirm: lawful basis and the 30-day period]**
- Nobody can see who searched for them, and we do not show search history to anyone. Staff see a summary of a flagged
  pattern; opening the detail needs an admin and is itself logged.
- Request logs, error reports and metrics contain no search text, no filters and no people.

## 4. Likes from Search

A like from a search result is a normal like. The other person is **not told** unless they like you back, in which case
it is a match and a chat opens. There is a daily limit and one like per person per week from Search.

## 5. Limits and misuse

There are daily and per-minute limits on searches. Repeated narrow searches for one person, searching for someone who
blocked or passed you, bursts of query variations and repeatedly hitting limits are flagged for review. **Search can be
switched off for an account** automatically or by staff; the person sees only that Search is unavailable.
**[confirm: wording of the restriction message and any appeal route]**

## 6. Your rights

You can change or withdraw your choice at any time (set it to **Nobody**). Deleting your account removes your Search
choice, activity and flags. Your data export includes your Search choice, and nothing about whom you searched.
**[confirm: export wording]**

## 7. For the lawyer

1. Is the keyed shape hash plus at most three target ids "personal data" about the searcher and about those people?
   **[decide]**
2. Do we need the person's explicit consent beyond the discoverability choice before enabling **All colleges**?
   **[decide]**
3. Should the existing-user prompt be treated as a notice requiring acceptance? We chose "set to Nobody, ask once" as
   the safer option. **[confirm]**
