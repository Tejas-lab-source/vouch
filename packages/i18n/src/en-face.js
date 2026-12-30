// @ts-check

/**
 * English strings of the phone + face sign-up (Phase 30, ADR 0138): their own chunk, registered
 * when the sign-up steps load (`@vouch/i18n/face`), so they stay out of the first web download.
 */
export const enFace = Object.freeze({
  'face.title': 'Sign up with your phone',
  'face.verify.title': 'Check it’s you',
  'face.verify.done': 'You are face verified. Taking you in…',
  'face.verify.activating': 'Your face check passed. Setting up your account…',
  'face.verify.held':
    'Thanks. A person at Vouch needs to look at your sign-up before your account opens. This usually takes less than a day. You can close this page and sign in again later with the same email.',
  'face.verify.help': 'Questions? Write to {email}.',
  'face.intro':
    'For students without a college email: your phone, any email, a photo of your face and a short live check.',
  // Phase 31 (ADR 0144): without the phone step. No mention of a phone or an SMS code.
  'face.intro.noPhone':
    'For students without a college email: any email, a photo of your face and a short live check.',
  'face.notice.body.noPhone':
    'The photo and live check confirm you are a real person and keep one account per person. The photo is sealed and never shown to anyone.',
  'face.notice.title': 'Before you start',
  'face.notice.body':
    'We use your phone number to keep one account per person and to keep Vouch safe. It is never shown on your profile. The photo and live check confirm you are a real person; the photo is sealed and never shown to anyone.',
  'face.notice.read': 'Read the privacy notice',
  'face.notice.continue': 'I understand, continue',
  'face.progress': 'Step {n} of {total}',
  'face.step.phone': 'Phone',
  'face.step.email': 'Email',
  'face.step.details': 'Details',
  'face.step.photo': 'Photo',
  'face.step.live': 'Live check',
  'face.phone.label': 'Mobile number',
  'face.phone.hint': 'An Indian mobile number. We send a 6-digit code by SMS.',
  'face.phone.invalid': 'Enter a 10-digit Indian mobile number.',
  'face.phone.send': 'Send code',
  'face.phone.code': 'Code from the SMS',
  'face.phone.sent': 'If {phone} can receive texts, a code is on its way.',
  'face.phone.edit': 'Change number',
  'face.resend': 'Send a new code',
  'face.resendIn': 'Send a new code in {seconds}s',
  'face.email.title': 'Your email',
  'face.email.body': 'Any email you use. We send a code to it, and you sign in with it.',
  'face.email.phoneVerified': 'Phone verified: {phone}',
  'face.details.college': 'Your college',
  'face.details.collegeHint':
    'Used to suggest people nearby. Your profile never shows a college unless you later add your student ID.',
  'face.details.collegeRequired': 'Choose your college.',
  'face.details.gradYear': 'Graduation year',
  'face.details.biometric':
    'I agree to a short live face check. A face template is kept so each person has one account. I can withdraw this in Settings.',
  'face.details.biometricRequired': 'Agree to the live face check to continue.',
  'face.details.next': 'Next: a photo of your face and a short live check.',
  'face.camera.denied':
    'Camera access is off. Allow the camera in your browser or phone settings, then try again.',
  'face.camera.none': 'We could not find a camera. Continue on your phone instead.',
  'face.camera.busy': 'Another app is using the camera. Close it, then try again.',
  'face.camera.light': 'Find good, even light and look straight at the camera.',
  // Phase 32 (ADR 0145): every way the live check can fail gets its own plain message.
  'face.error.landscape': 'Hold your phone upright (portrait), then try again.',
  'face.error.slow':
    'Your connection is too slow for the face check. Move to stronger Wi-Fi or mobile signal and try again.',
  'face.error.service':
    'The face check service is not responding right now. Nothing was saved. Try again in a few minutes.',
  'face.error.expired': 'This face check timed out. Start a new one.',
  'face.error.limit':
    'You have used today’s face checks. Try again tomorrow. Your progress is saved.',
  'face.error.paused':
    'Face checks are paused for today because of high demand. Try again tomorrow. Your progress is saved.',
  'face.unsupported':
    'This browser cannot run the face check. Open this page in the latest Chrome, Safari or Firefox, or use “Continue on your phone”.',
  'face.continueOnPhone': 'Continue on your phone',
  'face.continueOnPhone.body':
    'Open this link on your phone to finish the live check there. It works once and expires soon.',
  'face.badge.explain':
    'Face verified: a live face check showed this is a real person. Their college is not confirmed yet.',
});
