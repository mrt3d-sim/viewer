import type { StreamMessage } from '../contracts/types';

export function parseStreamMessage(raw: unknown): StreamMessage | null {
  if (typeof raw !== 'string') return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const type = (value as { type?: unknown }).type;
  return type === 'snapshot' || type === 'delta' ? (value as StreamMessage) : null;
}

/** The messages of a recording, one per line. */
export function parseMessages(text: string): StreamMessage[] {
  return text
    .split('\n')
    .map(parseStreamMessage)
    .filter((m): m is StreamMessage => m !== null);
}
