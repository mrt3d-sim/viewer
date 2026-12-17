import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import { useStation } from '../state/StoreProvider';
import { useMode } from './mode';

/** The one clock (decision 111): the stream's sim_time, in WIB in every mode. No live region: never announced per tick. */
export function Clock({ config }: { config: AppConfig }) {
  const { t, lang } = useI18n();
  const time = useStation((s) => s.station?.snapshot.sim_time ?? null);
  const { label } = useMode(config);
  return (
    <div className="clock" role="group" aria-label={t('hud.clock', { time: time ? formatHm(time, lang) : '—', mode: label })}>
      <time className="clock-sim">{t('hud.wib', { time: time ? formatHm(time, lang, true) : '--:--:--' })}</time>
    </div>
  );
}
