import type { ErrorBody } from '../contracts/types';

export type ControlOutcome = 'ack' | 'timeout' | 'unreachable' | 'replay_mode' | 'rejected';

/** Longer than the api's own 2 s wait for the simulator. */
const TIMEOUT_MS = 5000;

/** Leaves every demo mode (decision 111). Never rejects: the outcome is shown beside the button. */
export async function returnToRealtime(apiBaseUrl: string): Promise<ControlOutcome> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/v1/control/realtime`, { method: 'POST', signal });
    if (res.ok) return 'ack';
    if (res.status === 504) return 'timeout';
    const body = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
    return body?.reason === 'replay_mode' ? 'replay_mode' : 'rejected';
  } catch {
    return signal.aborted ? 'timeout' : 'unreachable';
  }
}
