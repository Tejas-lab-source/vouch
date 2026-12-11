// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: {} } } }));

const { createCaptcha, subscribeCaptcha } = await import('../src/shared/lib/captcha.js');
const { captchaPage, parseCaptchaMessage } = await import('../src/shared/lib/captcha-page.js');

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
  vi.useRealTimers();
});

/** Collects what the host would see. */
function watch() {
  /** @type {(import('../src/shared/lib/captcha.js').CaptchaRequest | null)[]} */
  const seen = [];
  cleanups.push(subscribeCaptcha((request) => seen.push(request)));
  return seen;
}

describe('mobile captcha', () => {
  it('returns the dev token without a site key (development)', async () => {
    const seen = watch();
    await expect(createCaptcha({ siteKey: null })()).resolves.toBe('dev');
    expect(seen.filter(Boolean)).toEqual([]);
  });

  it('hands the request to the host and resolves with its token', async () => {
    const seen = watch();
    const pending = createCaptcha({ siteKey: '0xKEY' })();
    const request = seen.at(-1);
    expect(request?.siteKey).toBe('0xKEY');
    request?.resolve('real-token');
    await expect(pending).resolves.toBe('real-token');
    expect(seen.at(-1)).toBeNull();
  });

  it('rejects when the host reports an error, and clears the request', async () => {
    const seen = watch();
    const pending = createCaptcha({ siteKey: '0xKEY' })();
    seen.at(-1)?.reject(new Error('captcha failed (300030)'));
    await expect(pending).rejects.toThrow(/300030/);
    expect(seen.at(-1)).toBeNull();
  });

  it('fails after the timeout', async () => {
    vi.useFakeTimers();
    const seen = watch();
    const pending = createCaptcha({ siteKey: '0xKEY', timeoutMs: 1000 })();
    const check = expect(pending).rejects.toThrow(/timed out/);
    vi.advanceTimersByTime(1000);
    await check;
    expect(seen.at(-1)).toBeNull();
  });

  it('a newer request replaces an unanswered one', async () => {
    const seen = watch();
    const ask = createCaptcha({ siteKey: '0xKEY' });
    const first = ask();
    const second = ask();
    await expect(first).rejects.toThrow(/replaced/);
    seen.at(-1)?.resolve('second-token');
    await expect(second).resolves.toBe('second-token');
  });
});

describe('captcha page', () => {
  it('renders the widget with the site key, interaction-only, from Cloudflare', () => {
    const html = captchaPage('0xKEY');
    expect(html).toContain('sitekey: "0xKEY"');
    expect(html).toContain("appearance: 'interaction-only'");
    expect(html).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  });

  it('never lets the key close the script tag', () => {
    expect(captchaPage('</script><b>')).not.toContain('</script><b>');
  });

  it('reads only well-formed messages', () => {
    expect(parseCaptchaMessage('{"type":"token","token":"t"}')).toEqual({
      type: 'token',
      token: 't',
    });
    expect(parseCaptchaMessage('{"type":"error","code":"300030"}')).toEqual({
      type: 'error',
      code: '300030',
    });
    expect(parseCaptchaMessage('{"type":"interactive"}')).toEqual({ type: 'interactive' });
    expect(parseCaptchaMessage('{"type":"token","token":""}')).toBeNull();
    expect(parseCaptchaMessage('not json')).toBeNull();
  });
});
