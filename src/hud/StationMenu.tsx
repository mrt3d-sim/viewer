import { useI18n } from '../i18n/I18nProvider';
import { LINE, LIVE_STATION } from '../reference/stations';
import { Menu } from './Menu';

/** Decision 134: the North–South stations in line order; only the live one can be chosen, the rest are not simulated yet. */
export function StationMenu() {
  const { t } = useI18n();
  const code = t('station.bhi.code');
  return (
    <Menu
      className="station-menu"
      // The code is visible text too, so it is part of the name (WCAG 2.5.3).
      label={t('station.menu', { name: `${code} ${LIVE_STATION.name}` })}
      triggerClass="header-control station-chip"
      trigger={
        <>
          <span className="station-code" aria-hidden="true">
            {code}
          </span>
          <span className="station-name" aria-hidden="true">
            {LIVE_STATION.name}
          </span>
        </>
      }
      items={LINE.stations.map((s) =>
        s.status === 'live' ? { id: s.id, label: s.name } : { id: s.id, label: s.name, disabled: true, hint: t('station.not_simulated') },
      )}
      value={LIVE_STATION.id}
      onSelect={() => {}}
    />
  );
}
