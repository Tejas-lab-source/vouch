// @ts-check

/**
 * Hindi victim-help strings (Phase 15A): the only Hindi the first screen needs. NEEDS REVIEW by a
 * native speaker before launch. The rest of Hindi (`hi.js`) loads on demand (`loadHindi`), so it
 * stays out of the initial web bundle (Phase 23: budget 200 KB).
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hiCore = {
  'help.title': 'क्या कोई आपको धमका रहा है या ब्लैकमेल कर रहा है?',
  'help.intro': 'इसमें आपकी कोई गलती नहीं है, और आप अकेले नहीं हैं। अभी यह करें।',
  'help.dontPay': 'पैसे न दें। पैसे देने से वे लगभग कभी नहीं रुकते, और अक्सर और माँगते हैं।',
  'help.dontDelete': 'चैट डिलीट न करें। यही आपका सबूत है।',
  'help.saveEvidence': 'सबूत सहेजें: "यह चैट डाउनलोड करें" का इस्तेमाल करें (रिपोर्ट स्क्रीन में या चैट मेन्यू में)।',
  'help.chooseChat': 'डाउनलोड करने के लिए चैट चुनें:',
  'help.blockReport': 'Vouch पर उन्हें ब्लॉक और रिपोर्ट करें। निजी तस्वीरें हम तुरंत हटा देते हैं।',
  'help.call': 'राष्ट्रीय साइबर क्राइम हेल्पलाइन पर कॉल करें: {helpline} (मुफ़्त, 24 घंटे)।',
  'help.portal': '{portal} पर ऑनलाइन शिकायत करें।',
  'help.emailSupport': 'सहायता को ईमेल करें: {email}',
  'help.download': 'यह चैट डाउनलोड करें',
  'help.downloadWith': '{name} के साथ की चैट डाउनलोड करें',
  'help.downloaded': 'चैट डाउनलोड हो गई है।',
  'help.hindi': 'हिन्दी में पढ़ें',
  'help.english': 'Read in English',
  'settings.appearance.title': 'रूप-रंग',
  'nav.campus': 'कैंपस',
  'safety.more': 'और विकल्प',
  'settings.appearance.theme': 'थीम',
  'settings.appearance.system': 'सिस्टम',
  'settings.appearance.light': 'लाइट',
  'settings.appearance.dark': 'डार्क',
  'settings.appearance.hint': 'इसी डिवाइस पर सेव होता है। सिस्टम आपके डिवाइस की सेटिंग मानता है।',
};
