// @ts-check
import { describe, expect, it } from 'vitest';
import '../src/strings/all.js';
import { en } from '../src/all.js';
import { createTranslator, t } from '../src/index.js';

describe('i18n', () => {
  it('fills placeholders and leaves unknown ones visible', () => {
    expect(t('auth.code.sent', { email: 'a@b.edu' })).toBe(
      'We sent a code to a@b.edu. It expires in 10 minutes.',
    );
    expect(t('ui.otp.digit', { n: 1 })).toBe('Digit 1 of {total}');
  });

  it('throws on a missing key, so a missing string fails tests', () => {
    expect(() => t(/** @type {any} */ ('nope.missing'))).toThrow(/missing string/);
  });

  it('every string is non-empty and keys are dotted', () => {
    for (const [key, value] of Object.entries(en)) {
      const parts = key.split('.');
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.every((part) => /^[a-zA-Z]+$/.test(part))).toBe(true);
      expect(key.charAt(0)).toMatch(/[a-z]/);
      expect(value.trim().length).toBeGreaterThan(0);
    }
    expect(createTranslator('en')('app.name')).toBe('Vouch');
  });
});

describe('Hindi (Phase 15A, victim help; marked for review)', () => {
  it('translates the victim help screen and falls back to English elsewhere', async () => {
    const { hi } = await import('../src/hi.js');
    const th = createTranslator('hi');
    expect(th('help.call', { helpline: '1930' })).toContain('1930');
    expect(th('help.dontPay')).not.toBe(t('help.dontPay'));
    expect(th('app.name')).toBe('Vouch');
    for (const key of Object.keys(hi)) expect(Object.hasOwn(en, key)).toBe(true);
    for (const key of Object.keys(en).filter((k) => k.startsWith('help.'))) {
      expect(Object.hasOwn(hi, key), key).toBe(true);
    }
    // Owner, decision 30: evidence is saved with "Download this chat", never screenshots.
    expect(t('help.saveEvidence')).toBe(
      'Save evidence: use Download this chat (in the report screen or the chat menu).',
    );
    expect(t('help.download')).toBe('Download this chat');
    expect(th('help.saveEvidence')).toContain(th('help.download'));
    const hiText = new Map(Object.entries(hi));
    for (const [key, text] of Object.entries(en).filter(([k]) => k.startsWith('help.'))) {
      expect(text, key).not.toMatch(/screenshot/i);
      expect(hiText.get(key) ?? '', key).not.toMatch(/स्क्रीनशॉट/);
    }
  });
});

describe('Hindi Gossip strings (Phase 19 follow-up)', () => {
  it('covers every gossip key with the same placeholders as English', async () => {
    const { hi } = await import('../src/hi.js');
    const hindi = new Map(Object.entries(hi));
    const english = new Map(Object.entries(en));
    const keys = [...english.keys()].filter(
      (k) => k === 'home.tabs.gossip' || k.startsWith('gossip.'),
    );
    expect(keys.length).toBeGreaterThan(80);
    const holes = (/** @type {string} */ s) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of keys) {
      const text = hindi.get(key);
      expect(text, key).toBeTruthy();
      expect(holes(String(text)), key).toEqual(holes(String(english.get(key))));
    }
  });
});

describe('Hindi Phase 30 strings (phone + face sign-up)', () => {
  it('covers every face, student and face-auth key with the same placeholders as English', async () => {
    const { hi } = await import('../src/hi.js');
    const hindi = new Map(Object.entries(hi));
    const english = new Map(Object.entries(en));
    const keys = [...english.keys()].filter(
      (k) =>
        k.startsWith('face.') ||
        k.startsWith('student.') ||
        k.startsWith('auth.face.') ||
        k === 'card.verified.face',
    );
    expect(keys.length).toBeGreaterThan(50);
    const holes = (/** @type {string} */ s) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of keys) {
      const text = hindi.get(key);
      expect(text, key).toBeTruthy();
      expect(holes(String(text)), key).toEqual(holes(String(english.get(key))));
    }
  });
});

describe('Phase 33: tap-to-use prompt answers', () => {
  it('has three valid answers for every prompt', async () => {
    const { PROMPT_ANSWERS } = await import('../src/prompt-answers.js');
    const { PROMPT_LABELS } = await import('../src/catalog-labels.js');
    expect(PROMPT_ANSWERS).toHaveLength(PROMPT_LABELS.length);
    for (const answers of PROMPT_ANSWERS) {
      expect(answers).toHaveLength(3);
      for (const a of answers) {
        expect(a.trim().length).toBeGreaterThanOrEqual(10);
        expect(a.length).toBeLessThanOrEqual(200);
      }
    }
  });
});
