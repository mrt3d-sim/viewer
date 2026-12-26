import type { Past } from '../state/store';

/** The state with the 110 minutes before it; undefined when the api gives none: no connection, or older than contract 0.5.0. */
export async function loadPast(apiBaseUrl: string, stop: AbortSignal): Promise<Past | undefined> {
  try {
    const res = await fetch(new URL('/api/v1/state?history=true', apiBaseUrl), { cache: 'no-store', signal: stop });
    const state = (await res.json()) as Partial<Past>;
    return state.history && (state as Past);
  } catch {
    return undefined;
  }
}
