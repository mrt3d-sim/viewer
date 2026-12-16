import { useEffect, useState } from 'react';
import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { useStation } from '../state/StoreProvider';

const WIB = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' });

/** Wall clock in Asia/Jakarta, minute precision, re-rendered on each minute boundary. */
function useWib(now: () => number): string {
  const [text, setText] = useState(() => WIB.format(now()));
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = now();
      setText(WIB.format(t));
      id = setTimeout(tick, 60_000 - (t % 60_000));
    };
    tick();
    return () => clearTimeout(id);
  }, [now]);
  return text;
}

/** The speed the clock moves at on screen: a recording plays the simulation back mockRate times faster. */
export function useSpeed(config: AppConfig): number | null {
  const multiplier = useStation((s) => s.station?.snapshot.clock.multiplier ?? null);
  return multiplier === null ? null : multiplier * (config.mockMode ? config.mockRate : 1);
}

/** Clock pair (DESIGN): simulated time + speed tag, and the real time in WIB. No live region: never announced per tick. */
export function Clocks({ config, now = Date.now }: { config: AppConfig; now?: () => number }) {
  const { t } = useI18n();
  const simTime = useStation((s) => s.station?.snapshot.sim_time ?? null);
  const paused = useStation((s) => s.station?.snapshot.clock.paused ?? false);
  const speed = useSpeed(config);
  const wib = useWib(now);
  return (
    <div className="clocks" role="group" aria-label={t('hud.clocks')}>
      <div className="clock">
        <span className="clock-label">{t('hud.sim_time')}</span>
        <span className="clock-value">
          <span className="clock-sim">{simTime ?? '--:--:--'}</span>
          {paused ? (
            <span className="clock-tag" data-paused="true">
              {t('hud.paused')}
            </span>
          ) : speed !== null ? (
            <span className="clock-tag" title={t('hud.speed_label', { n: speed })}>
              <span className="sr-only">{t('hud.speed_label', { n: speed })}</span>
              <span aria-hidden="true">{t('hud.speed', { n: speed })}</span>
            </span>
          ) : null}
        </span>
      </div>
      <div className="clock">
        <span className="clock-label">{t('hud.wib')}</span>
        <span className="clock-value">
          <time className="clock-wib">{wib}</time>
        </span>
      </div>
    </div>
  );
}
