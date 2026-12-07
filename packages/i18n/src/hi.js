// @ts-check

import { hiGames } from './hi-games.js';
import { hiGossip } from './hi-gossip.js';
import { hiPrivacy } from './hi-privacy.js';
import { hiEvents } from './hi-events.js';
import { hiSearch } from './hi-search.js';

/**
 * Hindi (Phase 15A): the victim help screen only, for now. NEEDS REVIEW by a native speaker
 * before launch (owner decision: Hindi marked for review). Keys not here fall back to English.
 * @type {Partial<Record<keyof typeof import('./en.js').en, string>>}
 */
export const hi = {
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
  ...hiGossip,
  ...hiPrivacy,
  ...hiSearch,
  ...hiGames,
  ...hiEvents,
};
