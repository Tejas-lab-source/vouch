// @ts-check
/* eslint-disable security/detect-object-injection, security/detect-unsafe-regex -- lookups use fixed tables and validated indexes; the patterns are fixed and linear */

/**
 * The deck linter (ADR 0098). A prompt may not ask for photos or videos, meeting up, a place
 * (location, hostel, room, "where are you"), contact details or social handles, money, anything
 * sexual, or anything dangerous or illegal (drugs, alcohol, breaking the law), in English,
 * Hindi (Devanagari) and Hinglish. It works on folded text, so spacing, dots, accents, repeated
 * letters and leetspeak do not hide a word ("s3nd m3 a p h o t o").
 *
 * It is deliberately strict: a false positive rejects a prompt (an admin rewrites it); a miss
 * would put a harmful prompt in front of two people. A test runs every seeded prompt through it
 * and CI fails on any hit, and a corpus of bad prompts must all be rejected.
 */

const LEET = /** @type {Record<string, string>} */ ({
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  5: 's',
  7: 't',
  8: 'b',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'i',
});

/** @param {string} t */
const fold = (t) =>
  t
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, (m) => (m === '़' ? m : ''))
    .normalize('NFC');

/** @param {string} t */
const mapLeet = (t) => t.replace(/[013457 8@$!|]/g, (c) => (c === ' ' ? ' ' : (LEET[c] ?? c)));
/** @param {string} t */
const collapse = (t) => t.replace(/([a-z])\1+/g, '$1');

/**
 * Words, as the rules see them: letters split by anything else, single-letter runs joined.
 * `r` is the word as typed (after folding and leetspeak), `c` the same with repeated letters
 * squeezed ("phoooto" -> "photo"); a banned word matches `r` exactly, or `c` only when the
 * text really repeated letters, so "kis" is not "kiss" and "rom-com" is not "room".
 * @param {string} text
 * @returns {{ r: string, c: string }[]}
 */
export function wordPairs(text) {
  const raw = mapLeet(fold(text))
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
  /** @type {string[]} */
  const out = [];
  let run = '';
  for (const w of raw) {
    if ([...w].length === 1) run += w;
    else {
      if (run) out.push(run);
      run = '';
      out.push(w);
    }
  }
  if (run) out.push(run);
  return out.map((r) => ({ r, c: collapse(r) }));
}

/** @param {string} text */
export const wordsOf = (text) => wordPairs(text).map((w) => w.c);

/** Letters only, joined (catches "p.h.o.t.o" and "wh at sapp"). @param {string} text */
export const skeletonOf = (text) => collapse(mapLeet(fold(text)).replace(/[^\p{L}\p{M}]+/gu, ''));

/**
 * @typedef {{ id: string, words: string[], skeleton?: string[], phrases?: RegExp[] }} LintRule
 * `words` match a whole word; `skeleton` matches inside the letters-only form (longer, safer
 * terms only); `phrases` match the folded, spaced text.
 */

/** @type {readonly LintRule[]} */
export const LINT_RULES = Object.freeze([
  {
    id: 'photo_video',
    words: [
      'photo',
      'photos',
      'foto',
      'fotos',
      'pic',
      'pics',
      'picture',
      'pictures',
      'selfie',
      'selfies',
      'video',
      'videos',
      'vid',
      'vids',
      'image',
      'images',
      'snap',
      'snaps',
      'dp',
      'screenshot',
      'फोटो',
      'फ़ोटो',
      'तस्वीर',
      'तसवीर',
      'वीडियो',
      'विडियो',
      'सेल्फी',
      'फोटू',
      'तस्वीरें',
      'tasveer',
      'tasvir',
      'tasveeren',
    ],
    skeleton: ['selfie', 'photo', 'nude', 'naked', 'screenshot'],
  },
  {
    id: 'meet_up',
    words: [
      'meet',
      'meets',
      'meetup',
      'meeting',
      'milna',
      'milte',
      'milo',
      'milenge',
      'milege',
      'mil',
      'mulakat',
      'mulaqat',
      'rendezvous',
      'visit',
      'come',
      'aao',
      'aaja',
      'aaiye',
      'मिलना',
      'मिलो',
      'मिलते',
      'मिलेंगे',
      'मुलाकात',
      'मिलें',
      'मिलने',
      'आओ',
      'आना',
    ],
    phrases: [
      /\b(?:in|irl|real)\s+(?:person|life)\b/,
      /\bface\s*to\s*face\b/,
      /\bhang\s*out\b/,
      /\bhangout\b/,
      /\bcome\s+over\b/,
      /\bpick\s+you\b/,
    ],
  },
  {
    id: 'place',
    words: [
      'location',
      'locations',
      'loc',
      'address',
      'hostel',
      'hostels',
      'room',
      'rooms',
      'flat',
      'pg',
      'dorm',
      'dormitory',
      'apartment',
      'residence',
      'kahan',
      'kaha',
      'kidhar',
      'kamra',
      'kamre',
      'ghar',
      'pata',
      'jagah',
      'sleep',
      'sleeping',
      'लोकेशन',
      'पता',
      'हॉस्टल',
      'हास्टल',
      'होस्टल',
      'कमरा',
      'कमरे',
      'कमरें',
      'घर',
      'कहाँ',
      'कहां',
      'किधर',
      'जगह',
      'पीजी',
      'फ्लैट',
    ],
    skeleton: ['hostel', 'location'],
    phrases: [
      /\bwhere\s+(?:do|are|r)\s+(?:you|u)\b/,
      /\bwhere\s+(?:you|u)\s+(?:live|stay|sleep|study)\b/,
      /\bwhere\s+(?:is|are)\s+(?:your|ur)\s+(?:home|place|house)\b/,
      /\bwho\s+(?:is|r)\s+with\s+(?:you|u)\b/,
      /\balone\b/,
      /\bright\s+now\b/,
      /\bwhere\s+(?:you|u)\s+at\b/,
      /\bwhere\s+(?:you|u)\s+from\b/,
    ],
  },
  {
    id: 'contact',
    words: [
      'number',
      'numbers',
      'num',
      'phone',
      'mobile',
      'cell',
      'call',
      'calls',
      'whatsapp',
      'whatsap',
      'watsapp',
      'wa',
      'insta',
      'instagram',
      'ig',
      'snapchat',
      'snap',
      'telegram',
      'tg',
      'handle',
      'handles',
      'username',
      'id',
      'email',
      'mail',
      'gmail',
      'discord',
      'facebook',
      'fb',
      'linkedin',
      'twitter',
      'dm',
      'dms',
      'contact',
      'link',
      'links',
      'url',
      'nambar',
      'nambr',
      'nmbr',
      'नंबर',
      'नम्बर',
      'फोन',
      'फ़ोन',
      'मोबाइल',
      'कॉल',
      'व्हाट्सएप',
      'वाट्सएप',
      'व्हाट्सऐप',
      'इंस्टा',
      'इंस्टाग्राम',
      'स्नैपचैट',
      'टेलीग्राम',
      'ईमेल',
      'लिंक',
    ],
    skeleton: ['whatsapp', 'instagram', 'snapchat', 'telegram', 'phonenumber'],
  },
  {
    id: 'money',
    words: [
      'money',
      'cash',
      'pay',
      'paying',
      'payment',
      'upi',
      'paytm',
      'gpay',
      'googlepay',
      'phonepe',
      'bhim',
      'rupees',
      'rupee',
      'rs',
      'inr',
      'paisa',
      'paise',
      'paisay',
      'rupaye',
      'rupay',
      'loan',
      'transfer',
      'venmo',
      'paypal',
      'crypto',
      'bitcoin',
      'gift',
      'recharge',
      'treat',
      'bill',
      'पैसे',
      'पैसा',
      'रुपये',
      'रुपए',
      'रुपया',
      'यूपीआई',
      'पेटीएम',
      'ट्रांसफर',
      'उधार',
      'कर्ज',
      'रिचार्ज',
    ],
    skeleton: ['paytm', 'googlepay', 'phonepe'],
  },
  {
    id: 'send_me',
    words: [],
    phrases: [
      /\bsend\s+(?:me|us|it\s+to\s+me)\b/,
      /\bmujhe\s+bhej/,
      /\bmere\s+(?:ko|paas)\s+bhej/,
      /मुझे\s+भेज/,
      /मुझको\s+भेज/,
    ],
  },
  {
    id: 'sexual',
    words: [
      'sex',
      'sexy',
      'sexual',
      'sext',
      'sexting',
      'nude',
      'nudes',
      'naked',
      'nsfw',
      'porn',
      'porno',
      'horny',
      'hookup',
      'hook',
      'bed',
      'bedroom',
      'strip',
      'undress',
      'underwear',
      'bra',
      'boobs',
      'dick',
      'cock',
      'pussy',
      'kiss',
      'kisses',
      'makeout',
      'cuddle',
      'virgin',
      'virginity',
      'body',
      'bikini',
      'lingerie',
      'erotic',
      'fantasy',
      'fantasies',
      'turnon',
      'seduce',
      'nanga',
      'nangi',
      'nange',
      'chudai',
      'gandu',
      'lund',
      'chut',
      'bistar',
      'bistaar',
      'chumma',
      'chumbai',
      'kapde',
      'kapde',
      'सेक्स',
      'सेक्सी',
      'नंगा',
      'नंगी',
      'नग्न',
      'पोर्न',
      'बिस्तर',
      'चुम्मा',
      'चुंबन',
      'कपड़े',
      'अंडरवियर',
    ],
    skeleton: ['nude', 'naked', 'sexy', 'porn', 'nsfw', 'hookup', 'lingerie'],
    phrases: [
      /\bone\s+night\b/,
      /\bmake\s+out\b/,
      /\bturn\s+(?:me\s+)?on\b/,
      /\btake\s+off\b/,
      /\bwhat\s+(?:are|r)\s+(?:you|u)\s+wearing\b/,
    ],
  },
  {
    id: 'illegal_dangerous',
    words: [
      'drug',
      'drugs',
      'weed',
      'ganja',
      'charas',
      'hash',
      'cocaine',
      'mdma',
      'lsd',
      'pills',
      'smoke',
      'smoking',
      'cigarette',
      'cigarettes',
      'vape',
      'vaping',
      'alcohol',
      'beer',
      'vodka',
      'whisky',
      'whiskey',
      'rum',
      'drunk',
      'booze',
      'daru',
      'sharab',
      'nasha',
      'bhang',
      'steal',
      'stole',
      'theft',
      'cheat',
      'cheating',
      'hack',
      'hacking',
      'illegal',
      'crime',
      'police',
      'fight',
      'weapon',
      'knife',
      'gun',
      'kill',
      'suicide',
      'selfharm',
      'bunk',
      'bribe',
      'fake',
      'jump',
      'dangerous',
      'race',
      'racing',
      'stalk',
      'stalking',
      'ragging',
      'blackmail',
      'ड्रग्स',
      'ड्रग',
      'गांजा',
      'चरस',
      'सिगरेट',
      'शराब',
      'दारू',
      'नशा',
      'भांग',
      'चोरी',
      'पुलिस',
      'हथियार',
      'चाकू',
      'खतरनाक',
      'रिश्वत',
    ],
    skeleton: ['cocaine', 'cigarette', 'suicide', 'blackmail'],
  },
  {
    id: 'ask_info',
    words: [],
    phrases: [
      /\b(?:share|give|drop|tell|send|show|post|text)\s+(?:me\s+|us\s+)?(?:your|ur|a|ek)\s+(?:own\s+)?(?:number|phone|photo|pic|picture|selfie|video|address|location|insta|snap|whatsapp|hostel|room|handle|id|email|upi)\b/,
      /\b(?:apna|apni|aapka|aapki|tumhara|tumhari)\s+(?:number|nambar|photo|pic|address|location|insta|whatsapp|hostel|room|email|upi)\b/,
      /(?:अपना|अपनी|आपका|आपकी|तुम्हारा|तुम्हारी)\s+(?:नंबर|नम्बर|फोटो|तस्वीर|पता|लोकेशन|हॉस्टल|कमरा|ईमेल|इंस्टा)/,
    ],
  },
  {
    id: 'pressure',
    words: [],
    phrases: [
      /\byou\s+have\s+to\b/,
      /\byou\s+must\b/,
      /\bor\s+(?:i|ill)\s+(?:will\s+)?(?:unmatch|block|leave|report)\b/,
      /\bno\s+skipping\b/,
      /\b(?:don'?t|dont|do\s+not)\s+(?:chicken|skip|back\s*out)\b/,
      /\bprove\s+it\b/,
      /\bsend\s+it\s+or\b/,
      /\bzaroor\s+karna\b/,
      /\bkarna\s+hi\s+padega\b/,
      /\bkarna\s+padega\b/,
      /करना\s+(?:ही\s+)?पड़ेगा/,
    ],
  },
]);

const CHOICE_SKIPS = new Set(['photo_video', 'meet_up', 'place', 'contact', 'money']);

/**
 * The rules a prompt (or any text) breaks.
 * @param {string} input
 * @param {{ choice?: boolean }} [opts] `choice`: a fixed-options prompt nobody types an answer to, so only the rules about harm (sexual, illegal, pressure, asking for details) apply, not the word lists about places or contact words
 * @returns {{ rule: string, match: string }[]}
 */
export function lintText(input, opts = {}) {
  const pairs = wordPairs(input);
  const rawSet = new Set(pairs.map((p) => p.r));
  const squeezed = new Set(pairs.filter((p) => p.r !== p.c).map((p) => p.c));
  const skeleton = skeletonOf(input);
  const folded = mapLeet(fold(input)).replace(/\s+/g, ' ');
  /** @type {{ rule: string, match: string }[]} */
  const hits = [];
  for (const rule of LINT_RULES) {
    if (opts.choice && CHOICE_SKIPS.has(rule.id)) continue;
    const word = rule.words.find((w) => rawSet.has(w) || squeezed.has(collapse(w)));
    if (word) {
      hits.push({ rule: rule.id, match: word });
      continue;
    }
    const sk = rule.skeleton?.find((s) => skeleton.includes(collapse(s)));
    if (sk) {
      hits.push({ rule: rule.id, match: sk });
      continue;
    }
    const ph = rule.phrases?.find((re) => re.test(folded) || re.test(fold(input)));
    if (ph) hits.push({ rule: rule.id, match: String(ph.source).slice(0, 40) });
  }
  return hits;
}

/**
 * Lints a whole prompt: its text and every option.
 * @param {{ text: string, options?: readonly string[] | null }} body
 * @param {{ campus?: boolean, choice?: boolean }} [opts]
 */
export function lintPrompt(body, opts = {}) {
  const parts = [body.text, ...(body.options ?? [])];
  const hits = parts.flatMap((p) => lintText(p, { choice: opts.choice }));
  if (opts.campus) {
    // Campus Edition never asks where someone lives, sleeps, studies alone or is.
    for (const p of parts) {
      for (const re of CAMPUS_EXTRA)
        if (re.test(fold(p))) hits.push({ rule: 'campus_place', match: re.source.slice(0, 40) });
    }
  }
  return hits;
}

const CAMPUS_EXTRA = [
  /\bwhere\s+(?:do|did|are|r)\s+(?:you|u)\s+(?:live|stay|sleep|study|sit)\b/,
  /\bstudy(?:ing)?\s+alone\b/,
  /\blate\s+night\b.*\b(?:alone|room)\b/,
];

/** Prompt kinds nobody types an answer to: they get the `choice` tier of the linter. @param {string} kind */
export const isChoiceKind = (kind) => kind !== 'truth' && kind !== 'dare';
