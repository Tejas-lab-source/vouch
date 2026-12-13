// @ts-check

/**
 * Hindi College Hub and campus strings (Phase 26). NEEDS REVIEW by a native speaker before
 * launch. Keys not here fall back to English.
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hiCollege = {
  'campus.picker.title': 'आप किस कैंपस में हैं?',
  'campus.picker.body':
    '{college} के एक से ज़्यादा कैंपस हैं। अपना कैंपस चुनें ताकि आपको सही क्लब, इवेंट और लोग दिखें। बाद में बदलने का अनुरोध कर सकते हैं।',
  'campus.picker.save': 'कैंपस सेव करें',
  'campus.picker.later': 'अभी नहीं',
  'campus.change.title': 'कैंपस बदलें',
  'campus.change.body': 'कैंपस बदलने की समीक्षा एक एडमिन करता है। कारण बताएँ (वैकल्पिक)।',
  'campus.change.reason': 'कारण',
  'campus.change.send': 'बदलने का अनुरोध करें',
  'campus.change.pending': 'मंज़ूरी का इंतज़ार: {campus}',
  'campus.change.cancel': 'अनुरोध वापस लें',
  'campus.current': 'आपका कैंपस',
  'college.chip.label': 'आपका कॉलेज',
  'college.hub.title': 'आपका कॉलेज',
  'college.hub.disabled': 'कॉलेज हब अभी उपलब्ध नहीं है।',
  'college.hub.error': 'आपका कॉलेज लोड नहीं हो सका। फिर से कोशिश करें।',
  'college.hub.retry': 'फिर से कोशिश करें',
  'college.hub.tabs.label': 'कॉलेज हब के हिस्से',
  'college.hub.tabs.clubs': 'क्लब',
  'college.hub.tabs.events': 'इवेंट',
  'college.hub.tabs.gossip': 'गॉसिप',
  'college.hub.tabs.people': 'लोग',
  'college.hub.noTabs': 'आपके कॉलेज में अभी कुछ खुला नहीं है। जल्द देखें।',
  'college.hub.pickCampus': 'पहले अपना कैंपस चुनें, ताकि यहाँ आपके कैंपस के {campusTab} दिखें।',
  'college.hub.clubs.empty': 'यहाँ अभी कोई क्लब नहीं है।',
  'college.hub.events.empty': 'आपके कैंपस में कोई आने वाला इवेंट नहीं है।',
  'college.hub.events.all': 'सभी इवेंट',
  'college.hub.gossip.empty': 'अभी आपके कैंपस की कोई पोस्ट नहीं है।',
  'college.hub.gossip.consent': 'यहाँ पोस्ट पढ़ने के लिए {name} चालू करें।',
  'college.hub.gossip.open': '{name} खोलें',
  'college.hub.people.body':
    'सर्च में {college} के लोगों को खोजें। सिर्फ़ वही लोग दिखते हैं जिन्होंने खोजे जाने को चुना है।',
  'college.hub.people.open': '{college} में खोजें',
  'college.hub.loadMore': 'और दिखाएँ',
};
