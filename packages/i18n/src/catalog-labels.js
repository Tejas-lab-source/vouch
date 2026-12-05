// @ts-check

/**
 * Labels for the Profile v2 catalogs (Phase 16, ADR 0049), keyed by the stable catalog ids in
 * `@vouch/contracts`. English covers everything; Hindi covers only the short enums and the
 * relationship-style visibility explanations (owner decision D2). Interests, prompts and
 * courses stay English. The Hindi text NEEDS REVIEW by a native speaker before launch.
 */

/** @param {number} group @param {string[]} names */
const interestsOf = (group, names) =>
  Object.fromEntries(names.map((name, i) => [group * 100 + i + 1, name]));

export const INTEREST_LABELS = Object.freeze({
  ...interestsOf(1, [
    'Bollywood music',
    'Indie',
    'Hip-hop',
    'Classical',
    'Rock',
    'Pop',
    'Electronic',
    'Ghazals',
    'Live gigs',
    'Playing an instrument',
  ]),
  ...interestsOf(2, [
    'Cricket',
    'Football',
    'Badminton',
    'Basketball',
    'Gym',
    'Running',
    'Yoga',
    'Swimming',
    'Table tennis',
    'Cycling',
  ]),
  ...interestsOf(3, [
    'Street food',
    'Cooking',
    'Baking',
    'Chai',
    'Coffee',
    'Biryani',
    'Desserts',
    'Trying new cafes',
    'Healthy eating',
    'Cocktails and mocktails',
  ]),
  ...interestsOf(4, [
    'Road trips',
    'Trekking',
    'Beaches',
    'Mountains',
    'Camping',
    'Backpacking',
    'City breaks',
    'Photography walks',
    'Wildlife',
    'Spiritual trips',
  ]),
  ...interestsOf(5, [
    'Mobile games',
    'PC gaming',
    'Console gaming',
    'Esports',
    'Board games',
    'Chess',
    'Card games',
    'Quizzing',
    'Puzzles',
    'Game dev',
  ]),
  ...interestsOf(6, [
    'Drawing',
    'Painting',
    'Writing',
    'Poetry',
    'Photography',
    'Filmmaking',
    'Dance',
    'Theatre',
    'Crafts',
    'Fashion',
  ]),
  ...interestsOf(7, [
    'Coding',
    'Startups',
    'AI',
    'Robotics',
    'Design',
    'Reading',
    'Podcasts',
    'Finance',
    'Science',
    'Languages',
  ]),
  ...interestsOf(8, [
    'Movies',
    'Web series',
    'Anime',
    'Stand-up comedy',
    'K-drama',
    'Memes',
    'Documentaries',
    'Reality TV',
    'Books',
    'Comics',
  ]),
  ...interestsOf(9, [
    'Volunteering',
    'Environment',
    'Animal welfare',
    'Education',
    'Mental health',
    'Politics',
    'Social work',
    'Community events',
    'Fundraising',
    'Mentoring',
  ]),
  ...interestsOf(10, [
    'Hostel life',
    'Fests',
    'Clubs',
    'Debating',
    'Late-night canteen',
    'Hackathons',
    'Sports teams',
    'Student council',
    'Music society',
    'Study groups',
  ]),
  ...interestsOf(11, ['Dogs', 'Cats', 'Plants', 'Thrifting']),
});

export const INTEREST_GROUP_LABELS = Object.freeze({
  music: 'Music',
  sports_fitness: 'Sports and fitness',
  food_drink: 'Food and drink',
  travel_outdoors: 'Travel and outdoors',
  gaming: 'Gaming',
  arts_creativity: 'Arts and creativity',
  tech_learning: 'Tech and learning',
  entertainment: 'Entertainment',
  causes_community: 'Causes and community',
  campus_life: 'Campus life',
  pets_everyday: 'Pets and everyday',
});

export const PROMPT_LABELS = Object.freeze([
  'My ideal Sunday is',
  'The way to my heart is',
  'A fact that surprises people about me',
  'My go-to comfort food',
  'The best trip I have taken',
  'I am weirdly good at',
  'Two truths and a lie',
  'My canteen order is',
  'A song I never skip',
  'The last thing that made me laugh',
  'I get along best with people who',
  'My most unpopular opinion',
  'Something I am learning right now',
  'A small thing that makes my day',
  'My perfect first meeting is',
  'I am looking for someone who',
  'The movie I can rewatch forever',
  'My hostel survival tip',
  'On a free weekend you will find me',
  'My biggest green flag is',
  'A hobby I want to try',
  'The book that changed my mind',
  'My love language is',
  'I will always say yes to',
  'The most spontaneous thing I have done',
  'My exam-week personality is',
  'A place I want to visit next',
  'What I bring to the group chat',
  'My dream job is',
  'Ask me about',
]);

export const COURSE_LABELS = Object.freeze([
  'Computer science',
  'Electronics',
  'Mechanical',
  'Civil',
  'Electrical',
  'Chemical',
  'Information technology',
  'Other engineering',
  'Physics',
  'Chemistry',
  'Mathematics',
  'Biology',
  'Other sciences',
  'Commerce',
  'Business and management',
  'Economics',
  'Literature',
  'History',
  'Psychology',
  'Political science',
  'Other arts',
  'Law',
  'Medicine and health',
  'Design and architecture',
  'Media and communication',
  'Something else',
]);

export const LANGUAGE_LABELS = Object.freeze([
  'English',
  'Hindi',
  'Bengali',
  'Marathi',
  'Telugu',
  'Tamil',
  'Gujarati',
  'Urdu',
  'Kannada',
  'Odia',
  'Malayalam',
  'Punjabi',
  'Assamese',
  'Maithili',
  'Santali',
  'Kashmiri',
  'Nepali',
  'Sindhi',
  'Konkani',
  'Dogri',
  'Manipuri',
  'Bodo',
  'Sanskrit',
  'Bhojpuri',
  'Rajasthani',
  'Tulu',
]);

export const STATE_LABELS = Object.freeze({
  'IN-AP': 'Andhra Pradesh',
  'IN-AR': 'Arunachal Pradesh',
  'IN-AS': 'Assam',
  'IN-BR': 'Bihar',
  'IN-CG': 'Chhattisgarh',
  'IN-GA': 'Goa',
  'IN-GJ': 'Gujarat',
  'IN-HR': 'Haryana',
  'IN-HP': 'Himachal Pradesh',
  'IN-JH': 'Jharkhand',
  'IN-KA': 'Karnataka',
  'IN-KL': 'Kerala',
  'IN-MP': 'Madhya Pradesh',
  'IN-MH': 'Maharashtra',
  'IN-MN': 'Manipur',
  'IN-ML': 'Meghalaya',
  'IN-MZ': 'Mizoram',
  'IN-NL': 'Nagaland',
  'IN-OD': 'Odisha',
  'IN-PB': 'Punjab',
  'IN-RJ': 'Rajasthan',
  'IN-SK': 'Sikkim',
  'IN-TN': 'Tamil Nadu',
  'IN-TS': 'Telangana',
  'IN-TR': 'Tripura',
  'IN-UP': 'Uttar Pradesh',
  'IN-UK': 'Uttarakhand',
  'IN-WB': 'West Bengal',
  'IN-AN': 'Andaman and Nicobar Islands',
  'IN-CH': 'Chandigarh',
  'IN-DH': 'Dadra and Nagar Haveli and Daman and Diu',
  'IN-DL': 'Delhi',
  'IN-JK': 'Jammu and Kashmir',
  'IN-LA': 'Ladakh',
  'IN-LD': 'Lakshadweep',
  'IN-PY': 'Puducherry',
});

/** Short enums: English and Hindi. */
export const ENUM_LABELS = Object.freeze({
  lookingFor: {
    long_term: { en: 'A long-term relationship', hi: 'लंबा रिश्ता' },
    short_term: { en: 'Something short-term', hi: 'कुछ समय का साथ' },
    figuring_out: { en: 'Still figuring it out', hi: 'अभी तय नहीं किया' },
    new_friends: { en: 'New friends', hi: 'नए दोस्त' },
  },
  relationshipStyle: {
    monogamy: { en: 'Monogamy', hi: 'एक साथी' },
    ethical_non_monogamy: { en: 'Ethical non-monogamy', hi: 'सहमति से एक से अधिक साथी' },
    polyamory: { en: 'Polyamory', hi: 'बहु-साथी रिश्ते' },
    relationship_anarchy: { en: 'Relationship anarchy', hi: 'बिना नियमों के रिश्ते' },
    something_casual: { en: 'Something casual', hi: 'कुछ हल्का-फुल्का' },
    not_sure: { en: 'Not sure yet', hi: 'अभी पक्का नहीं' },
    prefer_not_to_say: { en: 'Prefer not to say', hi: 'बताना नहीं चाहते' },
  },
  drinking: {
    never: { en: 'Never', hi: 'कभी नहीं' },
    sometimes: { en: 'Sometimes', hi: 'कभी-कभी' },
    often: { en: 'Often', hi: 'अक्सर' },
    prefer_not: { en: 'Prefer not to say', hi: 'बताना नहीं चाहते' },
  },
  smoking: {
    never: { en: 'Never', hi: 'कभी नहीं' },
    sometimes: { en: 'Sometimes', hi: 'कभी-कभी' },
    often: { en: 'Often', hi: 'अक्सर' },
    prefer_not: { en: 'Prefer not to say', hi: 'बताना नहीं चाहते' },
  },
  workout: {
    never: { en: 'Never', hi: 'कभी नहीं' },
    sometimes: { en: 'Sometimes', hi: 'कभी-कभी' },
    often: { en: 'Often', hi: 'अक्सर' },
  },
  diet: {
    vegetarian: { en: 'Vegetarian', hi: 'शाकाहारी' },
    eggetarian: { en: 'Eggetarian', hi: 'अंडाहारी' },
    non_vegetarian: { en: 'Non-vegetarian', hi: 'मांसाहारी' },
    vegan: { en: 'Vegan', hi: 'वीगन' },
    jain: { en: 'Jain', hi: 'जैन' },
    prefer_not: { en: 'Prefer not to say', hi: 'बताना नहीं चाहते' },
  },
  styleVisibility: {
    profile: {
      en: 'Shown on your profile and used for matching',
      hi: 'आपकी प्रोफ़ाइल पर दिखेगा और मैचिंग में इस्तेमाल होगा',
    },
    matching_only: {
      en: 'Used for matching only; never shown to anyone',
      hi: 'सिर्फ़ मैचिंग में इस्तेमाल होगा; किसी को दिखाया नहीं जाएगा',
    },
    hidden: {
      en: 'Hidden: not shown and not used for matching',
      hi: 'छिपा हुआ: न दिखेगा, न मैचिंग में इस्तेमाल होगा',
    },
  },
  dealbreakerFields: {
    looking_for: { en: 'What they are looking for', hi: 'वे क्या ढूँढ रहे हैं' },
    relationship_style: { en: 'Relationship style', hi: 'रिश्ते का तरीका' },
    smoking: { en: 'Smoking', hi: 'धूम्रपान' },
    diet: { en: 'Vegetarian or not', hi: 'शाकाहारी या नहीं' },
  },
});

/**
 * The label of a short enum value in a locale (Hindi, then English as the fallback).
 * @param {keyof typeof ENUM_LABELS} kind
 * @param {string} value
 * @param {'en' | 'hi'} [locale]
 * @returns {string}
 */
export function enumLabel(kind, value, locale = 'en') {
  const kinds = new Map(Object.entries(ENUM_LABELS));
  const entry = new Map(Object.entries(kinds.get(kind) ?? {})).get(value);
  if (!entry) throw new Error(`missing label: ${kind}.${value}`);
  return new Map(Object.entries(entry)).get(locale) ?? entry.en;
}

/**
 * English label of a catalog entry by kind and id. Throws on an unknown id, so a catalog
 * entry added without a label fails the tests.
 * @param {'interest' | 'prompt' | 'course' | 'language' | 'state' | 'interestGroup'} kind
 * @param {number | string} id
 * @returns {string}
 */
export function catalogLabel(kind, id) {
  /** @type {string | undefined} */
  let label;
  if (kind === 'interest') label = new Map(Object.entries(INTEREST_LABELS)).get(String(id));
  else if (kind === 'prompt') label = PROMPT_LABELS.at(Number(id) - 1);
  else if (kind === 'course') label = COURSE_LABELS.at(Number(id) - 1);
  else if (kind === 'language') label = LANGUAGE_LABELS.at(Number(id) - 1);
  else if (kind === 'state') label = new Map(Object.entries(STATE_LABELS)).get(String(id));
  else label = new Map(Object.entries(INTEREST_GROUP_LABELS)).get(String(id));
  if (label === undefined) throw new Error(`missing label: ${kind}.${id}`);
  return label;
}
