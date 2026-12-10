// @ts-check
/**
 * Start-up for hosts without a pre-deploy step (the free plan, `render.free.yaml`): run the
 * migrations (expand-only, ADR 0006), then start the server exactly as the image's CMD does.
 * One plain command (`node src/start-with-migrations.js`), so it does not depend on how the host
 * splits or quotes a start command. A failed migration stops the start; the server is never
 * started on a schema it does not expect.
 *
 * The server runs as a child process with the image's flags (heap size, tracing preload);
 * SIGTERM and SIGINT are passed on so its graceful drain still runs, and its exit code is ours.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MIGRATE = fileURLToPath(new URL('../migrations/run.js', import.meta.url));
const PRELOAD = fileURLToPath(new URL('./otel-preload.js', import.meta.url));
const MAIN = fileURLToPath(new URL('./main.js', import.meta.url));

/**
 * Runs node with the given arguments and resolves with its exit code.
 * @param {string[]} args
 * @param {(child: import('node:child_process').ChildProcess) => void} [onStart]
 * @returns {Promise<number>}
 */
function run(args, onStart) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    onStart?.(child);
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

const migrated = await run([MIGRATE, 'up']);
if (migrated !== 0) {
  process.exitCode = migrated;
} else {
  process.exitCode = await run(
    ['--max-old-space-size-percentage=75', '--import', PRELOAD, MAIN],
    (server) => {
      for (const signal of /** @type {const} */ (['SIGTERM', 'SIGINT'])) {
        process.on(signal, () => server.kill(signal));
      }
    },
  );
}
