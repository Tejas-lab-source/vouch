// @ts-check
import { ModerationFailure, parseOpenAiResponse } from '../../domain/model-result.js';

/**
 * Layer 2 provider: the OpenAI Moderation API (ADR 0073). Only the post text is sent: no author,
 * no user data, no metadata. Every failure becomes a `ModerationFailure` with a fixed kind, and
 * no message, URL, response body or the text itself ever goes into an error or a log.
 * @param {{ apiKey: string, model: string, endpoint?: string, timeoutMs: number, fetch?: typeof fetch }} options
 * @returns {import('../../ports.js').TextModeration}
 */
export function createOpenAiModeration(options) {
  const url = options.endpoint ?? 'https://api.openai.com/v1/moderations';
  const doFetch = options.fetch ?? fetch;
  return {
    name: 'openai',
    /** @param {string} text */
    async classify(text) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      let response;
      try {
        response = await doFetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${options.apiKey}`,
          },
          body: JSON.stringify({ model: options.model, input: text }),
          signal: controller.signal,
        });
      } catch (error) {
        throw new ModerationFailure(
          /** @type {any} */ (error)?.name === 'AbortError' ? 'timeout' : 'error',
        );
      } finally {
        clearTimeout(timer);
      }
      if (response.status === 429) throw new ModerationFailure('rate_limited');
      if (response.status === 402 || response.status === 403) throw new ModerationFailure('quota');
      if (!response.ok) throw new ModerationFailure('error');
      let json;
      try {
        json = await response.json();
      } catch {
        throw new ModerationFailure('malformed');
      }
      return parseOpenAiResponse(json);
    },
  };
}
