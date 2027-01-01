// @ts-check

/**
 * Hindi for Phase 33 "Simple Vouch" (core keys added in Phase 33 and `en-simple.js`). NEEDS
 * REVIEW by a native speaker before launch, like the rest of the Hindi.
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hiSimple = {
  'common.error': 'यह नहीं हो पाया। अपना इंटरनेट कनेक्शन जाँचें और फिर से कोशिश करें।',
  'error.form': 'कुछ जानकारी ठीक करनी है। जो भरा है उसे जाँचें और फिर से कोशिश करें।',
  'error.signedOut': 'आप साइन आउट हो गए। जारी रखने के लिए फिर से साइन इन करें।',
  'error.forbidden': 'आप अभी यह नहीं कर सकते। अगर यह गलती लगे, तो सपोर्ट से संपर्क करें।',
  'error.notFound': 'यह अब उपलब्ध नहीं है। वापस जाएँ और कुछ और आज़माएँ।',
  'error.conflict': 'आपके इस्तेमाल करते समय यह बदल गया। रीफ़्रेश करके फिर से कोशिश करें।',
  'error.server': 'हमारी तरफ़ कुछ टूट गया। एक मिनट रुककर फिर से कोशिश करें।',
  'error.update': 'ऐप का यह वर्शन बहुत पुराना है। जारी रखने के लिए ऐप अपडेट करें।',
  'error.profileIncomplete': 'पहले अपनी प्रोफ़ाइल पूरी करें। क्या बाकी है, यह देखने के लिए प्रोफ़ाइल खोलें।',
  'error.photoLimit': 'आपकी फ़ोटो की सीमा पूरी हो गई है। नई जोड़ने के लिए एक हटाएँ।',
  'error.notMatched': 'अब आपका इस व्यक्ति से मैच नहीं है।',
  'error.blocked': 'आप इस व्यक्ति से संपर्क नहीं कर सकते।',
  'error.conversationClosed': 'यह चैट खत्म हो गई है, इसलिए नए मैसेज नहीं भेजे जा सकते।',
  'error.messageRejected':
    'यह मैसेज नहीं भेजा गया क्योंकि यह हमारे नियम तोड़ता है। इसे बदलकर फिर से कोशिश करें।',
  'error.textRejected': 'कुछ शब्दों की अनुमति नहीं है। टेक्स्ट बदलकर फिर से कोशिश करें।',
  'error.restricted': 'आपके खाते पर यह रुका हुआ है। अपना ईमेल देखें या सपोर्ट से संपर्क करें।',
  'error.consent': 'पहले नोटिस स्वीकार करें, फिर कोशिश करें।',
  'error.unavailable': 'यह अभी उपलब्ध नहीं है। बाद में कोशिश करें।',
  'auth.code.invalid': 'यह कोड सही नहीं है। नया ईमेल देखें और फिर से कोशिश करें।',
  'auth.code.paste': 'कोड पेस्ट करें',
  'auth.code.changeEmail': 'दूसरा ईमेल इस्तेमाल करें',
  'signup.birth.day': 'दिन',
  'signup.birth.month': 'महीना',
  'signup.birth.year': 'साल',
  'signup.birth.choose': 'चुनें',
  'deck.empty.body': 'आपकी सेटिंग्स से मेल खाने वाले सभी लोग आप अभी देख चुके हैं।',
  'deck.empty.widen': 'उम्र की सीमा बढ़ाएँ',
  'deck.empty.finish': 'अपनी प्रोफ़ाइल पूरी करें',
  'deck.empty.invite': 'दोस्तों को बुलाएँ',
  'deck.empty.invite.text': 'मेरे साथ Vouch पर आओ, कॉलेज छात्रों का डेटिंग ऐप: {url}',
  'deck.empty.invite.copied': 'लिंक कॉपी हो गया। इसे अपने दोस्तों को भेजें।',
  'settings.notifications.updates': 'अन्य अपडेट (ग्रेजुएशन रिमाइंडर, प्रोफ़ाइल और क्लब सूचनाएँ)',
  'settings.notifications.always':
    'सुरक्षा और सेफ़्टी सूचनाएँ हमेशा भेजी जाती हैं, क्योंकि ये आपके खाते की रक्षा करती हैं।',
  'simple.loading': 'लोड हो रहा है…',
  // Stage 2
  'simple.photos.checking.title': 'आपकी फ़ोटो जाँची जा रही हैं',
  'simple.photos.checking.body':
    'इसमें आमतौर पर कुछ मिनट लगते हैं। आप अपनी प्रोफ़ाइल बनाते रहिए। 2 फ़ोटो मंज़ूर होने तक इसे कोई नहीं देखता।',
  'simple.photos.continueNow': 'जाँच के दौरान आगे बढ़ें',
  'simple.photos.needTwo': 'आगे बढ़ने के लिए अपनी 2 फ़ोटो जोड़ें।',
  'simple.photos.rejected': 'एक फ़ोटो मंज़ूर नहीं हुई। अपनी एक और साफ़ फ़ोटो जोड़ें ताकि 2 हो जाएँ।',
  'simple.photos.main.none':
    'सुझाव: आपकी मुख्य फ़ोटो में कोई चेहरा नहीं मिला। मुख्य फ़ोटो के लिए सिर्फ़ आपकी साफ़ फ़ोटो सबसे अच्छी रहती है। आप किसी और फ़ोटो को मुख्य बना सकते हैं या नई जोड़ सकते हैं।',
  'simple.photos.main.many':
    'सुझाव: आपकी मुख्य फ़ोटो में एक से ज़्यादा लोग हैं। मुख्य फ़ोटो के लिए सिर्फ़ आपकी फ़ोटो सबसे अच्छी रहती है, ताकि लोग जानें कि आप कौन हैं। आप किसी और फ़ोटो को मुख्य बना सकते हैं या नई जोड़ सकते हैं।',
  'simple.discover.waiting.title': 'लगभग तैयार',
  'simple.discover.waiting.body':
    'आपकी 2 फ़ोटो मंज़ूर होते ही यहाँ लोग दिखेंगे। तब तक देखिए प्रोफ़ाइल कैसी दिखती है।',
  'simple.discover.photos': 'फ़ोटो सँभालें',
  'simple.discover.editProfile': 'प्रोफ़ाइल बदलें',
  'simple.example.badge': 'उदाहरण',
  'simple.example.label': 'उदाहरण प्रोफ़ाइल, असली व्यक्ति नहीं',
  'simple.example.one.interests': 'संगीत · चाय · लंबी सैर',
  'simple.example.one.prompt': 'एक परफ़ेक्ट रविवार: आराम से नाश्ता और नई प्लेलिस्ट।',
  'simple.example.two.interests': 'क्रिकेट · फ़ोटोग्राफ़ी · स्ट्रीट फ़ूड',
  'simple.example.two.prompt': 'मुझसे पूछिए: कैंपस के पास सबसे अच्छे मोमो।',
  'simple.example.three.interests': 'किताबें · बोर्ड गेम · कोडिंग',
  'simple.example.three.prompt': 'मैं ढूँढ रहा/रही हूँ: नए कैफ़े साथ आज़माने वाला कोई।',
  // Stage 3: चार चरणों वाली प्रोफ़ाइल।
  'simple.onboarding.match.title': 'आप किससे मिलना चाहेंगे?',
  'simple.onboarding.match.meet': 'मुझे दिखाएँ',
  'simple.onboarding.match.lookingFor': 'मैं ढूँढ रहा/रही हूँ',
  'simple.onboarding.ageNote': 'हम {min} से {max} साल के लोग दिखाते हैं। आप इसे सेटिंग्स में बदल सकते हैं।',
  'simple.onboarding.later': 'बायो और प्रॉम्प्ट आप कभी भी प्रोफ़ाइल बदलें में जोड़ सकते हैं। ये ज़रूरी नहीं हैं।',
  'simple.onboarding.stepOf': 'चरण {step} / {total}',
  'simple.upgrade.ready': 'और कुछ नहीं चाहिए। नीचे टैप करें, आपकी प्रोफ़ाइल तैयार है।',
  'simple.optional': 'वैकल्पिक',
  'simple.bio.starters': 'कोई आइडिया चाहिए? एक पर टैप करें, फिर वाक्य पूरा करें।',
  'simple.bio.starter.one': 'वीकेंड पर मैं अक्सर ',
  'simple.bio.starter.two': 'मैं सबसे ज़्यादा खुश तब होता/होती हूँ जब ',
  'simple.bio.starter.three': 'कैंटीन में मेरा पक्का ऑर्डर है ',
  'simple.bio.starter.four': 'मुझसे पूछिए ',
  'simple.bio.starter.five': 'कैंपस पर एक परफ़ेक्ट दिन है ',
  'simple.prompts.tapAnswer': 'एक जवाब पर टैप करें, या अपना लिखें',
  'simple.prompts.own': 'अपना लिखें',
  'simple.bioNudge.title': 'आपका मैच हो गया!',
  'simple.bioNudge.body':
    'छोटा-सा बायो उन्हें जवाब देने के लिए कुछ देता है। एक मिनट लगता है, और ये ज़रूरी नहीं है।',
  'simple.bioNudge.action': 'बायो जोड़ें',
  'simple.bioNudge.dismiss': 'अभी नहीं',
  // Stage 4: तीन टैब।
  'simple.nav.seeAll': 'सभी देखें',
};
