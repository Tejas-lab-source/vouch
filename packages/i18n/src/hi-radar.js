// @ts-check

/**
 * Hindi Radar strings (Phase 29: Radar 2.0 and the draft-2 consent text). NEEDS REVIEW by a
 * native speaker before launch, like all Hindi. Keys not here fall back to English.
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hiRadar = {
  'radar.title': 'रडार',
  'radar.intro.lead': 'रडार आपको अभी आपके आसपास के सत्यापित छात्र दिखाता है, सिर्फ़ तब जब वे भी दिखना चुनें।',
  'radar.intro.optIn':
    'यह अपनी मर्ज़ी से और दोनों तरफ़ से है। आप सिर्फ़ उन्हें देखते हैं जिन्होंने इसे चालू किया है और जो आपको देखने देते हैं।',
  'radar.intro.minute':
    'रडार चालू रहने पर आपका फ़ोन लगभग हर मिनट अपनी लोकेशन भेजता है, Vouch बंद होने पर भी।',
  'radar.intro.minuteWeb':
    'रडार चालू रहने पर यह ब्राउज़र लगभग हर मिनट आपकी लोकेशन भेजता है, सिर्फ़ तब तक जब तक यह टैब खुला है।',
  'radar.intro.snapped':
    'हमारा सर्वर आपकी लोकेशन को लगभग 150 मीटर के इलाके में बदल देता है और सटीक जगह मिटा देता है। लोकेशन का कोई इतिहास नहीं रखा जाता।',
  'radar.intro.autoOff': 'रडार 12 घंटे बाद अपने आप बंद हो जाता है। आप इसे कभी भी बंद कर सकते हैं।',
  'radar.intro.deleted':
    'रडार बंद होने या फ़ोन के लोकेशन भेजना बंद करने के कुछ ही देर बाद आपकी लाइव लोकेशन मिटा दी जाती है।',
  'radar.intro.zones': 'आप निजी जगहें चुन सकते हैं, जैसे जहाँ आप रहते हैं। वहाँ आप कभी नहीं दिखेंगे।',
  'radar.intro.noMap':
    'दूसरों को सिर्फ़ एक मोटी दूरी (बहुत पास, पास या आसपास) दिखती है, कभी आपकी जगह, संख्या या दिशा नहीं। कैंपस मैप सिर्फ़ यह दिखाता है कि नामित इलाकों में कितनी भीड़ है, कभी कोई व्यक्ति नहीं।',
  'radar.intro.withdraw':
    'आप रडार सेटिंग्स में सहमति वापस ले सकते हैं। इससे रडार बंद हो जाता है और आपकी रडार सेटिंग्स और निजी जगहें मिट जाती हैं।',
  'radar.intro.continue': 'आगे बढ़ें',
  'radar.visibility.title': 'रडार पर आपको कौन देख सकता है?',
  'radar.visibility.matches': 'सिर्फ़ मेरे मैच',
  'radar.visibility.all': 'सभी छात्र',
  'radar.permission.title': 'लोकेशन की अनुमति दें',
  'radar.permission.body':
    'Vouch आपकी लोकेशन सिर्फ़ तब इस्तेमाल करता है जब रडार चालू हो। फ़ोन पर आप अगले कदम में चुन सकते हैं कि यह Vouch बंद होने पर भी काम करे या नहीं।',
  'radar.permission.allow': 'लोकेशन की अनुमति दें',
  'radar.consent.agree': 'मैं ऊपर बताए अनुसार, रडार चालू रहने पर मेरी लोकेशन के इस्तेमाल के लिए सहमत हूँ।',
  'radar.consent.start': 'सहमत हूँ, रडार चालू करें',
  'radar.consent.draft': 'यह मसौदा है और लॉन्च से पहले बदल सकता है।',
  'radar.home.status': 'रडार',
  'radar.home.on': 'रडार चालू है',
  'radar.home.off': 'रडार बंद है',
  'radar.home.offBody':
    'रडार चालू करें ताकि आसपास के छात्र आपको ढूँढ सकें और आप उन्हें खोज सकें। यह 12 घंटे बाद अपने आप बंद हो जाता है।',
  'radar.home.turnOn': 'रडार चालू करें',
  'radar.home.turnOff': 'रडार बंद करें',
  'radar.home.turnedOff': 'रडार बंद है। आपकी लाइव लोकेशन मिटा दी गई।',
  'radar.home.offIn': '{hours} घंटे {minutes} मिनट में अपने आप बंद होगा',
  'radar.home.renew': '12 घंटे और चालू रखें',
  'radar.home.waiting': 'आपकी लोकेशन ली जा रही है…',
  'radar.home.waitingBody': 'आपके डिवाइस के पहली लोकेशन भेजते ही आसपास के छात्र आपको ढूँढ सकेंगे।',
  'radar.home.visible': 'आसपास के छात्र आपको ढूँढ सकते हैं।',
  'radar.home.webTab':
    'वेब पर रडार सिर्फ़ तब तक काम करता है जब तक यह टैब खुला है। इसे बंद करने के कुछ देर बाद आप नहीं दिखेंगे।',
  'radar.search.title': 'आसपास कौन है',
  'radar.search.start': 'खोज शुरू करें',
  'radar.search.again': 'फिर से खोजें',
  'radar.search.searching': 'खोज रहे हैं…',
  'radar.search.hint': 'खोजना और दिखना अलग हैं। यह दिखाता है कि अभी आपके आसपास कौन है।',
  'radar.search.needOn': 'खोजने के लिए रडार चालू करें।',
  'radar.search.waiting': 'अभी आपकी लोकेशन ली जा रही है। थोड़ी देर में फिर कोशिश करें।',
  'radar.search.empty': 'अभी आपके आसपास कोई नया नहीं है।',
  'radar.search.emptyBody': 'बाद में या किसी भीड़ वाली जगह पर फिर कोशिश करें।',
  'radar.search.done': 'अभी के लिए बस इतने ही।',
  'radar.like': 'पसंद',
  'radar.pass': 'छोड़ें',
  'radar.swipe.hint': 'अगर वे भी आपको पसंद करें, तो मैच हो जाएगा।',
  'radar.swipe.error': 'यह नहीं हो पाया। फिर कोशिश करें।',
  'radar.match.title': 'मैच हो गया!',
  'radar.match.body': 'आपने और {name} ने एक-दूसरे को पसंद किया।',
  'radar.match.chat': 'चैट खोलें',
  'radar.match.later': 'खोजते रहें',
  'radar.map.title': 'कैंपस में हलचल',
  'radar.map.hint':
    'आपके कैंपस के नामित इलाकों में अभी कितनी भीड़ है। यह कभी लोग या किसी की जगह नहीं दिखाता।',
  'radar.map.label': 'नामित इलाकों और उनकी भीड़ का कैंपस मैप',
  'radar.map.busy': 'भीड़',
  'radar.map.veryBusy': 'बहुत भीड़',
  'radar.map.quiet': 'शांत',
  'radar.map.area': '{name}: {level}',
  'radar.map.none': 'अभी तक कोई कैंपस इलाका नामित नहीं है।',
  'radar.map.updated': 'हर कुछ मिनट में अपडेट होता है।',
  'radar.likes.title': 'रडार पर आपको पसंद किया',
  'radar.likes.hint': 'मैच के लिए वापस पसंद करें, या छोड़ें। छोड़ने पर उन्हें नहीं बताया जाता।',
  'radar.likes.empty': 'अभी रडार पर कोई पसंद नहीं।',
  'radar.likes.more': 'और दिखाएँ',
  'radar.likes.open': 'देखें रडार पर किसने पसंद किया',
  'radar.state.hidden': 'अभी आप नहीं दिख रहे हैं।',
  'radar.state.restricted': 'अभी आपके खाते के लिए रडार उपलब्ध नहीं है।',
  'radar.state.error': 'रडार लोड नहीं हो सका।',
  'radar.state.retry': 'फिर कोशिश करें',
  'radar.state.offline': 'आप ऑफ़लाइन हैं। वापस आने पर रडार फिर चलेगा।',
  'radar.state.disabled': 'रडार अभी उपलब्ध नहीं है।',
  'radar.band.veryClose': 'बहुत पास',
  'radar.band.nearby': 'पास',
  'radar.band.around': 'आसपास',
  'radar.card.activeNow': 'अभी सक्रिय',
  'radar.card.activeRecently': 'हाल ही में सक्रिय',
  'radar.report': 'रिपोर्ट करें',
  'radar.block': 'ब्लॉक करें',
};
