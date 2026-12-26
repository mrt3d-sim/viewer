import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { say } from '../a11y/a11y.js';
import { useChoice } from '../a11y/choices';
import type { AppConfig } from '../config';
import { useMode } from '../hud/mode';
import { useI18n } from '../i18n/I18nProvider';
import { resolveMsg } from '../i18n/message';
import { useStation, useStationStore } from '../state/StoreProvider';
import { whatToSay, type Heard } from './whatToSay';

const CHECK_MS = 1000;
/** Long enough to be read out; then nobody finds old news on the page. */
const KEEP_MS = 8000;

function Voice({ config, quiet }: { config: AppConfig; quiet: boolean }) {
  const { t } = useI18n();
  const { speed } = useMode(config);
  const store = useStationStore();
  const heard = useRef<Heard | null>(null);
  const [said, setSaid] = useState<{ at: number; text: string } | null>(null);
  const check = useEffectEvent(() => {
    const snapshot = store.getState().station?.snapshot;
    if (!snapshot) return;
    const now = Date.now();
    // Nothing is read out in a tab in the background: what began there is said on the way back.
    const next = whatToSay(heard.current, snapshot, now, { quiet: quiet || document.hidden, speed });
    heard.current = next.heard;
    if (next.say.length === 0) return setSaid((last) => (last && now - last.at >= KEEP_MS ? null : last));
    const text = next.say.map((m) => resolveMsg(t, m)).join(' ');
    setSaid({ at: now, text });
    say(text);
  });
  useEffect(() => {
    const timer = setInterval(() => check(), CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="sr-only announcer" role="status">
      {said ? <p key={said.at}>{said.text}</p> : null}
    </div>
  );
}

/** The one place that tells a screen reader, and "Bacakan" while it is on, about trains and faults, politely (VIEW-24). Mounted when the loading screen has gone. */
export function Announcer({ config, quiet = false }: { config: AppConfig; quiet?: boolean }) {
  const show = useStation((s) => s.replay?.show ?? 'live');
  // Real time and each recording are worlds of their own: what is there on the way from one to the other is no news.
  return useChoice('announce') === 'off' ? null : <Voice key={show} config={config} quiet={quiet} />;
}
