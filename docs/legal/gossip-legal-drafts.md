# Gossip ☕: privacy notice section, community guidelines, terms additions (DRAFT)

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed by Phase 19. The in-app consent text is versioned separately (`GOSSIP_CONSENT_VERSION`). Gossip stays off in production until the owner confirms a lawyer has reviewed these texts. Items in **[square brackets]** are for the lawyer to decide.

## A. Privacy notice section

**What Gossip is.** Gossip is an optional feature where verified students post short anonymous text to other students at their college. Other students see a nickname, never your name.

**Anonymous to students. Not anonymous to Vouch.** We store which account wrote each post. No student, college or club can see it, and no screen, notification, export of another person or public data shows it. Only a Vouch administrator can look up an author, only for a stated reason (for example a threat, or a lawful request), and each such lookup is logged. We may share an author's details with the police or a court where the law requires it or where we believe in good faith there is a threat to someone's safety or life **[lawyer: wording and legal basis]**.

| Data                                     | Why                                         | How long                                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The post text and the nickname you chose | To show it, check it and respond to reports | Live posts for 7 days, then removed **[7 days is configurable]** and deleted after a further period **[30 days]**                                             |
| Your account id linked to the post       | Safety, abuse, legal requests               | Same as the post; kept longer for posts under a legal hold (threats, reported or removed posts) for as long as the law or an investigation needs **[period]** |
| Your reactions and reports               | To show counts and to stop abuse            | Reactions: until the post is deleted. Reports: as long as the post                                                                                            |
| Your consent and its text version        | To show you agreed                          | While your account exists                                                                                                                                     |

**Checking posts.** Every post is checked by software before anyone sees it. We send **only the post text** to a content-moderation service provided by OpenAI **[lawyer: processor terms, transfer outside India]**. We do not send your name, account id, college or any other detail. Posts the software cannot clear are read by our staff.

**Improving the checks.** During the beta, an administrator may export the **text only** of posts that our staff decided on (approved or rejected), with no account id, no post id and no exact time, and with any post that still names a person left out. We use these texts to test and improve the safety filters. A rejected post's text may include harmful language; an approved post's text may be a student's words. **[lawyer: whether this needs its own notice line or consent, and whether to say how long the test collection is kept; students can ask us to remove a post, but because the texts carry no id we could not find it afterwards, so the notice should say this plainly.]** Each export is recorded in the audit log.

**Your choices.** You can delete your posts at any time. You can hide Gossip from your feed. You can withdraw Gossip consent: your posts, reactions and settings are deleted, except posts we must keep under a legal hold. Deleting your account removes your posts in the same way.

## B. Community guidelines (Gossip)

1. Keep it about campus life, not about individuals. **Do not name or point to a real person**: no names, nicknames of real people, phone numbers, email addresses, social handles, roll numbers, rooms or descriptions that make one person easy to identify.
2. No threats, no encouraging violence, no sexual violence, no content about hurting yourself, no hate, no harassment, no bullying.
3. No accusations of crimes, no rumours about someone's health, relationships or private life, no sexual content, no drugs.
4. Text only. No links, images or attachments. Posts cannot be edited: delete and post again.
5. You can post up to 3 times a day with a 10-minute gap. Your account must be at least 7 days old.
6. Posts that break these rules are not published or are removed. Repeated breaches lead to a Gossip restriction or a ban.
7. If you are in danger or thinking about hurting yourself, please talk to someone now. Vouch safety help is in the app **[helplines to be filled in by the owner]**.
8. Report posts that break these rules with the Report button. Reports from trusted accounts count more, and a post with enough trusted reports is hidden until a person reviews it.

## C. Terms additions

- **Licence and responsibility.** You are responsible for what you post. You give Vouch a limited licence to store, check, display and remove your post for the purposes above **[lawyer]**.
- **Anonymity limits.** The anonymity of Gossip applies to other students. It does not protect posts that are threats, unlawful, or the subject of a lawful request **[lawyer]**.
- **Moderation.** We may refuse, hold, hide or remove any post, and restrict or end access to Gossip, without notice where a post breaks the guidelines or the law **[lawyer: notice and appeal]**.
- **No guarantee.** Software checks are not perfect. Posts are opinions of their authors, not of Vouch **[lawyer: intermediary safe harbour (IT Act s.79) and grievance officer wording]**.
- **Grievances.** Takedown and grievance requests go through the existing grievance route with the post id **[lawyer]**.
