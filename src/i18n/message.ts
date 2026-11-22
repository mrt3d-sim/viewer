import type id from './id.json';

export type MessageKey = keyof typeof id;
export type MessageParams = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** A catalog message whose params may themselves be messages (e.g. a localized facility name). */
export interface Msg {
  key: MessageKey;
  params?: Record<string, string | number | Msg>;
}

export function makeT(catalog: Record<MessageKey, string>): Translate {
  return (key, params) =>
    catalog[key].replace(/\{(\w+)\}/g, (m, name: string) => (params && name in params ? String(params[name]) : m));
}

export function resolveMsg(t: Translate, value: string | Msg): string {
  if (typeof value === 'string') return value;
  if (!value.params) return t(value.key);
  const params: MessageParams = {};
  for (const [k, v] of Object.entries(value.params)) params[k] = typeof v === 'object' ? resolveMsg(t, v) : v;
  return t(value.key, params);
}
