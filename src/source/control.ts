import type { ErrorBody } from '../contracts/types';

export type ControlOutcome = 'ack' | 'timeout' | 'unreachable' | 'replay_mode' | 'rejected' | 'rate_limited' | 'forbidden';

/** Longer than the api's own 2 s wait for the simulator. */
const TIMEOUT_MS = 5000;

async function send(apiBaseUrl: string): Promise<ControlOutcome | 'unauthorized'> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/v1/control/realtime`, { method: 'POST', credentials: 'include', signal });
    if (res.ok) return 'ack';
    if (res.status === 401) return 'unauthorized';
    if (res.status === 403) return 'forbidden';
    if (res.status === 429) return 'rate_limited';
    if (res.status === 504) return 'timeout';
    const body = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
    return body?.reason === 'replay_mode' ? 'replay_mode' : 'rejected';
  } catch {
    return signal.aborted ? 'timeout' : 'unreachable';
  }
}

/**
 * Leaves every demo mode (decision 111). Never rejects: the outcome is shown beside the button. `refresh` gets a new
 * access token after a 401, for one more try; 'unauthorized' means the session has ended.
 */
export async function returnToRealtime(apiBaseUrl: string, refresh: () => Promise<boolean>): Promise<ControlOutcome | 'unauthorized'> {
  const first = await send(apiBaseUrl);
  return first === 'unauthorized' && (await refresh().catch(() => false)) ? send(apiBaseUrl) : first;
}
