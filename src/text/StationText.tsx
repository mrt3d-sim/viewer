import type { ReactNode } from 'react';
import { alertText } from '../alerts/alertText';
import type { PresetId } from '../camera/presets';
import type { AppConfig } from '../config';
import type { Train } from '../contracts/types';
import { useMode } from '../hud/mode';
import { useI18n } from '../i18n/I18nProvider';
import { resolveMsg } from '../i18n/message';
import { goesTo } from '../reference/stations';
import { useFloor } from '../scene/floors';
import { facilityNameMsg } from '../selection/facilities';
import { formatHm, formatPercent } from '../selection/format';
import { isClosed, near, seconds } from '../state/simTime';
import { useStationThrottled } from '../state/StoreProvider';
import { carFreeAt } from '../world/carFree';
import { loadWord, phaseOf, viewName } from './words';

/** Names what the 3D view shows; StationCanvas points at it. */
export const SUMMARY_ID = 'station-summary';
export const TITLE_ID = 'station-text-title';
/** Calm enough to read along: no update more often than this. */
const TEXT_MS = 1000;

function TrainLine({ train }: { train: Train }) {
  const { t, lang } = useI18n();
  const late = Math.round(train.delay_s / 60);
  const parts = [
    t('text.train', { id: train.id, track: train.track, state: t(`train.state.${train.state}`) }),
    t('text.train.to', { name: goesTo(train.state) }),
    phaseOf(train) === 'gone' ? null : t('text.train.leaves', { t: formatHm(train.scheduled_departure, lang) }),
    late > 0 ? t('text.train.late', { n: late }) : null,
    t('text.train.load', { load: t(loadWord(train.load)), p: formatPercent(train.load) }),
  ];
  return <li>{parts.filter(Boolean).join(' ')}</li>;
}

/**
 * The 3D view in words (VIEW-24), from the state the scene draws: for screen readers beside the picture, and instead of it in the text
 * view. No live region: what changes is said by Announcer.
 */
export function StationText({
  config,
  view = null,
  scene = true,
  world = config.world,
  children,
}: {
  config: AppConfig;
  view?: PresetId | null;
  /** False while it loads and after it failed: then no floor and no view is in sight. */
  scene?: boolean;
  /** The streets round the station are there. */
  world?: boolean;
  children?: ReactNode;
}) {
  const { t, lang } = useI18n();
  const floor = useFloor();
  const { kind, label: mode } = useMode(config);
  const s = useStationThrottled((state) => state.station?.snapshot ?? null, TEXT_MS);
  const camera = scene ? viewName(view) : null;
  const now = s ? seconds(s.sim_time) : 0;
  const down = s?.facilities.filter((f) => f.status === 'out_of_service') ?? [];
  return (
    <section aria-labelledby={TITLE_ID}>
      <h1 id={TITLE_ID} tabIndex={-1}>
        {t('text.title', { station: t('station.bhi') })}
      </h1>
      <p id={SUMMARY_ID}>
        {s ? t('text.now', { time: formatHm(s.sim_time, lang), day: t(`daytype.${s.clock.day_type}`), mode }) : kind === 'disconnected' ? `${mode}.` : t('panel.loading')}{' '}
        {scene ? t('text.floor', { floor: t(`floor.${floor}`) }) : null} {camera ? t('text.view', { view: resolveMsg(t, camera) }) : null}
      </p>
      {children}
      {scene ? (
        <p>
          {t(`text.floor.${floor}`)} {world && floor === 'street' ? [t('text.world'), s && carFreeAt(s) ? t('text.carfree') : null, t('world.traffic'), t('cinema.about')].filter(Boolean).join(' ') : null}
        </p>
      ) : null}
      {s ? (
        <>
          <h2>{t('text.trains')}</h2>
          {s.trains.length === 0 ? (
            <p>{t(isClosed(s) ? 'closed.title' : 'text.trains.none')}</p>
          ) : (
            <ul>
              {[...s.trains].sort((a, b) => near(a.scheduled_departure, now) - near(b.scheduled_departure, now)).map((train) => (
                <TrainLine key={train.id} train={train} />
              ))}
            </ul>
          )}
          <h2>{t('kpi.people')}</h2>
          <ul>
            {[...s.platforms].sort((a, b) => a.track - b.track).map((p) => (
              <li key={p.track}>
                {t('text.platform', { track: p.track, n: p.waiting, crowd: t(`crowd.${p.crowd_level}`), p: formatPercent(p.occupancy) })}{' '}
                {p.next_departure ? t('text.platform.next', { t: formatHm(p.next_departure, lang) }) : null}
              </li>
            ))}
          </ul>
          <h2>{t('text.facilities')}</h2>
          {down.length === 0 ? (
            <p>{t('text.facilities.none', { n: s.facilities.length })}</p>
          ) : (
            <ul>
              {down.map((f) => (
                <li key={f.id}>{resolveMsg(t, facilityNameMsg(f.id))}</li>
              ))}
            </ul>
          )}
          <h2>{t('text.alerts')}</h2>
          {s.alerts.length === 0 ? (
            <p>{t('text.alerts.none')}</p>
          ) : (
            <ul>
              {s.alerts.map((a) => (
                <li key={a.id}>{t('text.alert', { severity: t(`alert.severity.${a.severity}`), alert: alertText(t, a), t: formatHm(a.raised_at, lang) })}</li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
