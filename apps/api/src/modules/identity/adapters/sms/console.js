// @ts-check

/**
 * Development SMS: logs the code with the last two digits of the number only. Refused in
 * production by the env contract.
 * @param {{ logger: import('pino').Logger, sink?: (message: { to: string, code: string }) => void }} options
 * @returns {import('../../ports.js').SmsSender}
 */
export function createConsoleSms({ logger, sink }) {
  return {
    name: 'dev',
    async sendOtp({ to, code }) {
      sink?.({ to, code });
      logger.info({ phoneEnding: to.slice(-2), devOtp: code }, 'development SMS: phone code');
    },
  };
}
