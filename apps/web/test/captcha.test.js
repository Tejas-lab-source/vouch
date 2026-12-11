// @ts-check
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Imports the module fresh with the given build-time site key.
 * @param {string | undefined} siteKey
 */
async function load(siteKey) {
  vi.resetModules();
  vi.doMock('../src/shared/config/index.js', () => ({ TURNSTILE_SITE_KEY: siteKey }));
  return import('../src/shared/lib/captcha.js');
}

afterEach(() => {
  vi.doUnmock('../src/shared/config/index.js');
  delete (/** @type {any} */ (window).turnstile);
  document.head.querySelectorAll('script').forEach((s) => s.remove());
});

describe('captchaToken', () => {
  it('returns the development token without a site key', async () => {
    const { captchaToken } = await load(undefined);
    await expect(captchaToken()).resolves.toBe('dev');
  });

  it('renders a Turnstile widget with the site key and returns its token', async () => {
    const remove = vi.fn();
    /** @type {Record<string, any>} */
    let options = {};
    /** @type {HTMLElement | null} */
    let container = null;
    /** @type {any} */ (window).turnstile = {
      render: (/** @type {HTMLElement} */ el, /** @type {Record<string, any>} */ opts) => {
        container = el;
        options = opts;
        setTimeout(() => opts.callback('token-123'), 0);
        return 'w1';
      },
      remove,
    };
    const { captchaToken } = await load('site-key');
    await expect(captchaToken()).resolves.toBe('token-123');
    expect(options.sitekey).toBe('site-key');
    expect(options.appearance).toBe('interaction-only');
    expect(remove).toHaveBeenCalledWith('w1');
    expect(container && document.body.contains(container)).toBe(false);
  });

  it('rejects when Turnstile reports an error, and cleans up', async () => {
    const remove = vi.fn();
    /** @type {any} */ (window).turnstile = {
      render: (/** @type {HTMLElement} */ _el, /** @type {Record<string, any>} */ opts) => {
        setTimeout(() => opts['error-callback'](), 0);
        return 'w2';
      },
      remove,
    };
    const { captchaToken } = await load('site-key');
    await expect(captchaToken()).rejects.toThrow('Turnstile check failed');
    expect(remove).toHaveBeenCalledWith('w2');
  });

  it('loads the Turnstile script when it is not on the page yet', async () => {
    const { captchaToken } = await load('site-key');
    const pending = captchaToken();
    const script = /** @type {HTMLScriptElement} */ (document.head.querySelector('script'));
    expect(script.src).toBe(
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    );
    /** @type {any} */ (window).turnstile = {
      render: (/** @type {HTMLElement} */ _el, /** @type {Record<string, any>} */ opts) => {
        setTimeout(() => opts.callback('loaded-token'), 0);
        return 'w3';
      },
      remove: () => {},
    };
    script.onload?.(new Event('load'));
    await expect(pending).resolves.toBe('loaded-token');
  });
});
