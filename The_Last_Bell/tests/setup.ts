/**
 * Vitest worker setup.
 *
 * Colyseus Cloud support calls `process.send("ready")` whenever it runs
 * inside a child process. Vitest's fork workers ARE child processes, and
 * that IPC message corrupts the test-runner channel. Removing
 * `process.send` before any module imports keeps the channel clean.
 */
if (typeof process.send === 'function') {
  (process as { send?: unknown }).send = undefined;
}
export {};
