// @ts-check
/* eslint-disable security/detect-unsafe-regex -- the patterns are fixed and linear */

/**
 * Pressure detection (ADR 0100): phrases that push someone to do something in a game ("do the
 * dare or I'll unmatch", "you have to", "send it or ..."), in English, Hindi and Hinglish. It
 * never blocks a message; it earns the recipient a gentle tip, and moderators see repeats.
 */
const PATTERNS = [
  /\bor\s+(?:i|ill|i'?ll|i\s+will)\s+(?:unmatch|block|leave|report|stop\s+talking|delete)\b/,
  /\bdo\s+(?:it|the\s+dare)\s+or\b/,
  /\bsend\s+it\s+or\b/,
  /\byou\s+(?:have|has|need|got)\s+to\s+(?:do|answer|send|say|tell)\b/,
  /\byou\s+must\s+(?:do|answer|send|say|tell)\b/,
  /\b(?:no\s+skip(?:ping)?|can'?t\s+skip|cannot\s+skip|you\s+can'?t\s+back\s*out)\b/,
  /\b(?:don'?t|dont|do\s+not)\s+(?:be\s+a\s+)?(?:chicken|coward|boring|skip)\b/,
  /\b(?:prove|show)\s+(?:me\s+)?(?:you\s+)?(?:like|love|care)\b/,
  /\b(?:karna|bolna|batana|bhejna|dikhana)\s+(?:hi\s+)?(?:padega|padegaa|hoga)\b/,
  /\bnahi\s+(?:kiya|bheja|bataya|bola)\s+(?:to|toh)\s+(?:unmatch|block|bye|chhod)/,
  /\bwarna\s+(?:unmatch|block|bye|chhod)/,
  /\bdare\s+(?:karna|pura\s+karo|complete\s+karo)\b/,
  /करना\s+(?:ही\s+)?(?:पड़ेगा|होगा)/,
  /नहीं\s+(?:किया|भेजा|बताया)\s+तो\s+(?:अनमैच|ब्लॉक|बाय)/,
  /वरना\s+(?:अनमैच|ब्लॉक|बाय|छोड़)/,
];

/** @param {string} body */
export function isPressure(body) {
  const t = ` ${body.normalize('NFKC').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()} `;
  return PATTERNS.some((re) => re.test(t));
}
