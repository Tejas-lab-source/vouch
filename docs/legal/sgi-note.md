# Note for the lawyer: synthetically generated information (SGI)

Status: for review. Not legal advice. Phase 15A, extra item from the owner.

## The question

The IT Amendment Rules (2025–2026, as notified) add duties around "synthetically generated
information": images, video or audio made or altered by AI to look real. Examples are
deepfake nudes and a face swapped onto someone else's photos. Which duties apply to Vouch?

## What Vouch does today

- **No AI generation.** Vouch never creates or alters images with AI. Photos are re-encoded
  and their metadata removed; nothing else is changed.
- **Sharing is narrow.** Users upload up to 6 photos to their own profile. Chat is text only:
  there are no image messages in v1.
- **Takedown.** Reports and the public form can name "intimate photos or videos of me" and
  "someone is pretending to be me":
  - that content is disabled at once, with a person reviewing within 2 hours (ADR 0033)
  - this covers deepfakes of a real person whether or not they are AI-made
- **Checks.** Every photo goes through AWS Rekognition moderation (nudity, violence, hate
  symbols). There is no dedicated deepfake detection.

## Questions for you

1. Are we a "significant social media intermediary" (the user threshold) or only an
   intermediary? Which SGI duties apply at each level? (For example: labelling, user
   declarations, technical measures to detect, and reporting.)
2. Since we do not offer AI generation tools, is a declaration at upload ("this photo is of
   me and not AI-made") enough? Should we add one to the photo upload screen?
3. Does a takedown of a reported deepfake within 2 hours meet the timeline? Should the 36 h
   (urgent) or 3 h (order) timeline apply instead to SGI that is not intimate?
4. Must we keep the removed SGI as evidence, and for how long? Today removed photos stay
   disabled, not deleted, until a moderator decides. Report evidence goes after 1 year.
5. Must the privacy notice or the terms mention SGI specifically?

## What we can add quickly if needed

- An upload declaration checkbox (a client change and one consent purpose).
- An "AI-generated or edited image of me" report category, mapped to the NCII priority.
- A labelled "AI-generated" flag on moderation decisions, for reporting.
