export const LOG_TAG = '[viewer]';

const logged = new WeakSet<object>();

/** Logs a failure once: the same error object reaching several handlers is written only the first time. */
export function logError(scope: string, error: unknown): void {
  if (typeof error === 'object' && error !== null) {
    if (logged.has(error)) return;
    logged.add(error);
  }
  console.error(LOG_TAG, scope, error);
}
