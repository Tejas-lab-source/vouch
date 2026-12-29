// @ts-check

/**
 * Hindi strings of Phase 30 (phone + face sign-up, face-verified members, the student lock).
 * NEEDS REVIEW by a native speaker before launch, like all Hindi. Keys not here fall back to
 * English.
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hiFace = {
  'auth.face.ticketInvalid': 'आपकी फ़ोन जाँच की समय-सीमा खत्म हो गई। अपना फ़ोन नंबर फिर से सत्यापित करें।',
  'student.required.title': 'सत्यापित छात्रों के लिए',
  'student.required.body':
    'Vouch का यह हिस्सा सत्यापित छात्रों के लिए है। इसे खोलने के लिए अपना स्टूडेंट आईडी अपलोड करें।',
  'student.required.action': 'स्टूडेंट आईडी अपलोड करें',
  'card.verified.face': 'चेहरा सत्यापित',
  'auth.face.switch': 'कॉलेज ईमेल नहीं है? अपने फ़ोन से साइन अप करें',
  'auth.face.switchNoPhone': 'कॉलेज ईमेल नहीं है? चेहरा जाँच से साइन अप करें',
  'auth.face.phoneNowRequired':
    'साइन अप अब फ़ोन जाँच से शुरू होता है। आगे बढ़ने के लिए अपना फ़ोन नंबर सत्यापित करें।',
  'face.intro.noPhone':
    'बिना कॉलेज ईमेल वाले छात्रों के लिए: कोई भी ईमेल, आपके चेहरे की एक फ़ोटो और एक छोटी लाइव जाँच।',
  'face.notice.body.noPhone':
    'फ़ोटो और लाइव जाँच से पता चलता है कि आप असली व्यक्ति हैं और हर व्यक्ति का एक ही खाता रहता है। फ़ोटो सील रहती है और किसी को नहीं दिखती।',
  'auth.face.phoneInUse': 'इस नंबर पर पहले से एक खाता है। अपने ईमेल से साइन इन करें।',
  'auth.face.captcha': 'हम यह नहीं जाँच पाए कि आप इंसान हैं। फिर से कोशिश करें।',
  'auth.face.unavailable': 'यह साइन अप अभी उपलब्ध नहीं है।',
  'auth.face.tryLater': 'हमारी तरफ़ कुछ गड़बड़ हुई। कुछ मिनट बाद फिर से कोशिश करें।',
  'student.notice.title': 'कुछ सदस्य चेहरे से सत्यापित हैं',
  'student.notice.body':
    'कुछ सदस्य कॉलेज ईमेल की जगह लाइव चेहरा जाँच से जुड़े हैं। जब तक वे स्टूडेंट आईडी अपलोड नहीं करते, उनका कॉलेज पक्का नहीं होता, इसलिए वह कभी नहीं दिखता। आप सिर्फ़ सत्यापित छात्र देखना चुन सकते हैं।',
  'student.notice.everyone': 'सबको दिखाएँ',
  'student.notice.only': 'सिर्फ़ सत्यापित छात्र',
  'student.verifiedOnly.label': 'सिर्फ़ सत्यापित छात्र दिखाएँ',
  'student.verifiedOnly.hint':
    'चेहरे से सत्यापित सदस्यों को छिपाएँ, और अपनी प्रोफ़ाइल उनसे छिपाएँ। आप इसे कभी भी बदल सकते हैं।',
  'student.idWaiting': 'आपके स्टूडेंट आईडी की जाँच हो रही है। हम आपको बताएँगे।',
  'face.title': 'अपने फ़ोन से साइन अप करें',
  'face.verify.title': 'पुष्टि करें कि यह आप ही हैं',
  'face.verify.done': 'आपका चेहरा सत्यापित हो गया है। आपको अंदर ले जा रहे हैं…',
  'face.intro':
    'बिना कॉलेज ईमेल वाले छात्रों के लिए: आपका फ़ोन, कोई भी ईमेल, आपके चेहरे की एक फ़ोटो और एक छोटी लाइव जाँच।',
  'face.notice.title': 'शुरू करने से पहले',
  'face.notice.body':
    'हम आपका फ़ोन नंबर हर व्यक्ति का एक ही खाता रखने और Vouch को सुरक्षित रखने के लिए इस्तेमाल करते हैं। यह आपकी प्रोफ़ाइल पर कभी नहीं दिखता। फ़ोटो और लाइव जाँच से पता चलता है कि आप असली व्यक्ति हैं; फ़ोटो सील रहती है और किसी को नहीं दिखती।',
  'face.notice.read': 'गोपनीयता सूचना पढ़ें',
  'face.notice.continue': 'मैं समझ गया/गई, आगे बढ़ें',
  'face.progress': 'चरण {n} / {total}',
  'face.step.phone': 'फ़ोन',
  'face.step.email': 'ईमेल',
  'face.step.details': 'जानकारी',
  'face.step.photo': 'फ़ोटो',
  'face.step.live': 'लाइव जाँच',
  'face.phone.label': 'मोबाइल नंबर',
  'face.phone.hint': 'एक भारतीय मोबाइल नंबर। हम SMS से 6 अंकों का कोड भेजते हैं।',
  'face.phone.invalid': '10 अंकों का भारतीय मोबाइल नंबर डालें।',
  'face.phone.send': 'कोड भेजें',
  'face.phone.code': 'SMS वाला कोड',
  'face.phone.sent': 'अगर {phone} पर मैसेज आ सकते हैं, तो कोड आ रहा है।',
  'face.phone.edit': 'नंबर बदलें',
  'face.resend': 'नया कोड भेजें',
  'face.resendIn': '{seconds} सेकंड में नया कोड भेजें',
  'face.email.title': 'आपका ईमेल',
  'face.email.body': 'आपका कोई भी ईमेल। हम उस पर कोड भेजते हैं, और आप उसी से साइन इन करते हैं।',
  'face.email.phoneVerified': 'फ़ोन सत्यापित: {phone}',
  'face.details.college': 'आपका कॉलेज',
  'face.details.collegeHint':
    'आसपास के लोग सुझाने के लिए। जब तक आपका स्टूडेंट आईडी जाँचा नहीं जाता, यह आपकी प्रोफ़ाइल पर कभी नहीं दिखता।',
  'face.details.collegeRequired': 'अपना कॉलेज चुनें।',
  'face.details.gradYear': 'ग्रेजुएशन का साल',
  'face.details.biometric':
    'मैं एक छोटी लाइव चेहरा जाँच के लिए सहमत हूँ। हर व्यक्ति का एक ही खाता रहे, इसके लिए चेहरे का एक टेम्पलेट रखा जाता है। मैं इसे सेटिंग्स में वापस ले सकता/सकती हूँ।',
  'face.details.biometricRequired': 'आगे बढ़ने के लिए लाइव चेहरा जाँच पर सहमति दें।',
  'face.details.next': 'अगला: आपके चेहरे की एक फ़ोटो और एक छोटी लाइव जाँच।',
  'face.camera.denied':
    'कैमरे की अनुमति बंद है। अपने ब्राउज़र या फ़ोन की सेटिंग्स में कैमरा चालू करें, फिर कोशिश करें।',
  'face.camera.none': 'हमें कोई कैमरा नहीं मिला। इसकी जगह अपने फ़ोन पर जारी रखें।',
  'face.camera.busy': 'कोई दूसरा ऐप कैमरा इस्तेमाल कर रहा है। उसे बंद करें, फिर कोशिश करें।',
  'face.camera.light': 'अच्छी, एक-सी रोशनी में रहें और सीधे कैमरे की ओर देखें।',
  'face.continueOnPhone': 'अपने फ़ोन पर जारी रखें',
  'face.continueOnPhone.body':
    'लाइव जाँच वहीं पूरी करने के लिए यह लिंक अपने फ़ोन पर खोलें। यह एक बार चलता है और जल्दी खत्म हो जाता है।',
  'face.badge.explain':
    'चेहरा सत्यापित: लाइव चेहरा जाँच से पता चला कि यह असली व्यक्ति है। इनका कॉलेज अभी पक्का नहीं है।',
};
