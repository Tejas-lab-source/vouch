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
});
