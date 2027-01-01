// @ts-check

/**
 * English strings of Phase 33 "Simple Vouch" screens that are not in the first download: the
 * four-step profile, photo checks, chat starters, shared things, likes on a photo or answer,
 * undo, launch dates and the waitlist. Registered when those screens load (`@vouch/i18n/simple`).
 */
export const enSimple = Object.freeze({
  'simple.loading': 'Loading…',

  // Stage 2: photos don't block
  'simple.photos.checking.title': 'Checking your photos',
  'simple.photos.checking.body':
    'This usually takes a few minutes. You can carry on with your profile. Nobody sees it until 2 photos are approved.',
  'simple.photos.continueNow': 'Continue while we check',
  'simple.photos.needTwo': 'Add 2 photos of yourself to continue.',
  'simple.photos.rejected':
    'One photo was not approved. Add another clear photo of yourself so you have 2.',
  'simple.photos.main.none':
    'Tip: we could not find a face in your main photo. A clear photo of just you works best as the main photo. You can make another photo the main one, or add a new one.',
  'simple.photos.main.many':
    'Tip: your main photo shows more than one person. A photo of just you works best as the main photo, so people know who you are. You can make another photo the main one, or add a new one.',
  'simple.discover.waiting.title': 'Almost ready',
  'simple.discover.waiting.body':
    'People appear here as soon as 2 of your photos are approved. Meanwhile, this is how a profile looks.',
  'simple.discover.photos': 'Manage photos',
  'simple.discover.editProfile': 'Edit profile',
  'simple.example.badge': 'Example',
  'simple.example.label': 'Example profile, not a real person',
  'simple.example.one.interests': 'Music · Chai · Long walks',
  'simple.example.one.prompt': 'A perfect Sunday: a slow breakfast and a new playlist.',
  'simple.example.two.interests': 'Cricket · Photography · Street food',
  'simple.example.two.prompt': 'Ask me about: the best momos near campus.',
  'simple.example.three.interests': 'Books · Board games · Coding',
  'simple.example.three.prompt': 'I am looking for: someone to try new cafés with.',
  // Stage 3: four-step profile.
  'simple.onboarding.match.title': 'Who would you like to meet?',
  'simple.onboarding.match.meet': 'Show me',
  'simple.onboarding.match.lookingFor': 'I am looking for',
  'simple.onboarding.ageNote':
    'We show people aged {min} to {max}. You can change this in Settings.',
  'simple.onboarding.later':
    'You can add a bio and prompts any time in Edit profile. They are optional.',
  'simple.onboarding.stepOf': 'Step {step} of {total}',
  'simple.upgrade.ready': 'Nothing else is needed. Tap below and your profile is ready.',
  'simple.optional': 'Optional',
  'simple.bio.starters': 'Need an idea? Tap one to start, then finish the sentence.',
  'simple.bio.starter.one': 'On weekends you will find me ',
  'simple.bio.starter.two': 'I am happiest when ',
  'simple.bio.starter.three': 'My go-to order at the canteen is ',
  'simple.bio.starter.four': 'Ask me about ',
  'simple.bio.starter.five': 'A perfect day on campus is ',
  'simple.prompts.tapAnswer': 'Tap an answer, or write your own',
  'simple.prompts.own': 'Write my own',
  'simple.bioNudge.title': 'You have a match!',
  'simple.bioNudge.body':
    'A short bio gives them something to reply to. It takes a minute and is optional.',
  'simple.bioNudge.action': 'Add a bio',
  'simple.bioNudge.dismiss': 'Not now',
  // Stage 4: three tabs.
  'simple.nav.seeAll': 'See all',
  // Stage 5: easier to talk.
  'simple.starter.title': 'Say hi with one tap',
  'simple.starter.send': 'Send: {text}',
  'simple.starter.interestOne': 'You like {thing} too! What got you into it?',
  'simple.starter.interestTwo': 'Okay, {thing} question: what is your favourite part?',
  'simple.starter.prompt': 'I liked your answer to “{prompt}”. Tell me more?',
  'simple.starter.hello': 'Hi {name}! How is your week going?',
  'simple.starter.hi': 'Hi! How is your week going?',
  'simple.starter.week': 'What was the best part of your day?',
  'simple.starter.weekend': 'Any plans for the weekend?',
  'simple.shared.title': 'You both like',
  'simple.undo.label': 'Undo pass',
  'simple.undo.done': 'Brought back',
  'simple.undo.failed': 'Could not undo that one',
  'simple.likeItem.photo': 'Like this photo',
  'simple.likeItem.prompt': 'Like this answer',
  'simple.likeItem.pick': 'Tap a photo or answer to like it, or just like the profile',
  'simple.likeItem.chosen': 'You are liking this one',
  'simple.likedYour.photo': '{name} liked your photo',
  'simple.likedYour.prompt': '{name} liked your answer to “{prompt}”',
  'simple.opening.title': 'Vouch opens at your college soon',
  'simple.opening.body': 'Finish your profile now. Discover opens when the countdown ends.',
  'simple.opening.days': 'days',
  'simple.opening.hours': 'hours',
  'simple.opening.minutes': 'min',
  'simple.opening.seconds': 'sec',
  'simple.opening.finish': 'Finish my profile',
  'simple.waitlist.title': 'Your college is not on Vouch yet',
  'simple.waitlist.body':
    'Leave this email and we will tell you when it opens. We keep only the email.',
  'simple.waitlist.consent': 'Email me when Vouch opens at my college (needed)',
  'simple.waitlist.marketing': 'Also send me other news from Vouch (optional)',
  'simple.waitlist.join': 'Join the waitlist',
  'simple.waitlist.done': 'You are on the list. We will email you when your college opens.',
  'simple.waitlist.code': 'To leave the list later, keep this code: {code}',
  'simple.waitlist.leave': 'Leave the list',
  'simple.waitlist.left': 'You have left the list.',
});
