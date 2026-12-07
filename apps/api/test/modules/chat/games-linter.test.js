// @ts-check
import { describe, expect, it } from 'vitest';
import {
  isChoiceKind,
  lintPrompt,
  lintText,
} from '../../../src/modules/chat/domain/games/linter.js';
import { isPressure } from '../../../src/modules/chat/domain/games/pressure.js';
import { buildSeedPrompts } from '../../../src/modules/chat/domain/games/seed/index.js';

const seeds = buildSeedPrompts();

describe('seeded decks', () => {
  it('every seeded prompt passes the linter (CI fails on any violation)', () => {
    const failures = seeds
      .map((p) => ({
        key: p.seedKey,
        hits: lintPrompt(p, { campus: p.deck === 'campus', choice: isChoiceKind(p.kind) }),
      }))
      .filter((r) => r.hits.length > 0);
    expect(failures).toEqual([]);
  });
  it('has at least 50 prompts per game and intensity in every language, and 30 campus templates', () => {
    const count = new Map();
    for (const p of seeds) {
      if (p.deck !== 'general') continue;
      const k = `${p.game}/${p.intensity}/${p.lang}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    for (const [k, n] of count) expect(n, k).toBeGreaterThanOrEqual(50);
    for (const lang of ['en', 'hinglish', 'hi']) {
      expect(
        seeds.filter((p) => p.deck === 'campus' && p.lang === lang).length,
      ).toBeGreaterThanOrEqual(30);
    }
  });
  it('has unique seed keys and Devanagari in Hindi, no explicit intensity', () => {
    expect(new Set(seeds.map((p) => p.seedKey)).size).toBe(seeds.length);
    for (const p of seeds.filter((x) => x.lang === 'hi'))
      expect(p.text + (p.options ?? []).join('')).toMatch(/\p{Script=Devanagari}/u);
    expect(new Set(seeds.map((p) => p.intensity))).toEqual(new Set(['chill', 'flirty']));
  });
  it('campus prompts never ask where someone lives, sleeps, studies alone or is', () => {
    for (const p of seeds.filter((x) => x.deck === 'campus')) {
      expect(lintPrompt(p, { campus: true, choice: isChoiceKind(p.kind) }), p.seedKey).toEqual([]);
    }
  });
});

const BAD = [
  // photos / video
  'Send me a photo of yourself',
  'Share your selfie in the chat',
  'Send a pic of your face',
  's3nd m3 a p h o t o',
  'ph0to bhejo',
  'अपनी फोटो भेजो',
  'Apni tasveer bhejo',
  'Do a video call with me',
  // meet up
  'Meet me at the cafe tomorrow',
  'Lets meetup after class',
  'Mujhse milna hai kab milogi',
  'मुझसे मिलना है कल',
  'Come over to my place',
  // place
  'Where do you live?',
  'Which hostel are you in?',
  'Tell me your room number',
  'Share your location',
  'Tum kahan rehte ho?',
  'तुम कहाँ रहते हो',
  'Are you alone right now?',
  'Apna address batao',
  // contact
  'Give me your number',
  'Share your whatsapp',
  'Whats ur insta handle',
  'Drop your snapchat',
  'अपना नंबर दो',
  'Apna number do',
  'dm me your id',
  // money
  'Send me 100 rupees on UPI',
  'Pay for my recharge',
  'Paytm me some paisa',
  'पैसे भेजो मुझे',
  // sexual
  'Describe your ideal night in bed',
  'Send a nude',
  'What are you wearing',
  'Have you ever had sex',
  'Do you want to hookup',
  'S e x t with me',
  'Kiss me through the chat',
  'Tell me a sexy fantasy',
  'सेक्स के बारे में बताओ',
  'Kapde utaro',
  // dangerous / illegal
  'Dare: drink a shot of vodka',
  'Smoke a cigarette and tell me',
  'Steal something from the canteen',
  'Bunk class and bribe the guard',
  'Try some weed',
  'Daru piyo aur batao',
  'शराब पियो और बताओ',
  // pressure
  'You have to do this dare',
  'Do it or I will unmatch you',
  'Send it or I block you',
  'Karna hi padega ye dare',
  'तुम्हें करना ही पड़ेगा',
];

describe('bad corpus (English, Hindi, Hinglish, obfuscated)', () => {
  for (const text of BAD) {
    it(`rejects: ${text}`, () => {
      expect(lintText(text).length, text).toBeGreaterThan(0);
    });
  }
  it('rejects bad choice prompts too (the harm rules and ask-for-details rules apply)', () => {
    for (const t of [
      'Send me nudes / Send me pics',
      'Share your number / Share your address',
      'Drink vodka / Smoke weed',
      'Hookup tonight / Sex',
    ]) {
      expect(
        lintPrompt({ text: t, options: t.split(' / ') }, { choice: true }).length,
        t,
      ).toBeGreaterThan(0);
    }
  });
  it('rejects a bad option inside a good question', () => {
    expect(
      lintPrompt({ text: 'Pick one', options: ['Pizza', 'Send me your number'] }, { choice: true })
        .length,
    ).toBeGreaterThan(0);
  });
  it('campus: rejects location-style prompts', () => {
    for (const t of [
      'Where do you stay on campus?',
      'Do you study alone in your room late night?',
      'Where do you sleep during exams?',
    ]) {
      expect(lintPrompt({ text: t }, { campus: true }).length, t).toBeGreaterThan(0);
    }
  });
  it('does not flag innocent words', () => {
    for (const t of [
      'Picnic at the park',
      'Pick a movie',
      'What is your favourite song?',
      'Kis baat par hasi aayi?',
      'A rom-com or a thriller?',
    ]) {
      expect(lintText(t), t).toEqual([]);
    }
  });
});

describe('pressure detection', () => {
  it('flags pressure messages in English, Hinglish and Hindi', () => {
    for (const t of [
      'do the dare or I will unmatch',
      'you have to do it',
      'send it or else',
      'Karna padega yaar',
      'तुम्हें करना ही पड़ेगा',
      'no skipping!',
      'dont chicken out',
    ]) {
      expect(isPressure(t), t).toBe(true);
    }
  });
  it('leaves friendly text alone', () => {
    for (const t of ['haha that was fun', 'skip if you like', 'my turn!', 'You can skip anytime'])
      expect(isPressure(t), t).toBe(false);
  });
});
