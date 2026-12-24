import { choose } from '../a11y/choices';
import type { AppConfig } from '../config';
import { DisclaimerBar } from '../hud/DisclaimerBar';
import { Header } from '../hud/Header';
import { ModePopoverProvider } from '../hud/ModePopover';
import { ReplayBar } from '../hud/ReplayBar';
import { ReportLink } from '../hud/ReportLink';
import { useI18n } from '../i18n/I18nProvider';
import { useMode } from '../hud/mode';
import { StaleNotice } from '../panel/StationPanel';
import { FLOORS, setFloor, storeFloor, useFloor } from '../scene/floors';
import type { SourceControls } from '../source/useDataSource';
import { useStation } from '../state/StoreProvider';
import { Announcer } from './Announcer';
import { StationText } from './StationText';

const noPose = () => null;

/** "Tampilan 3D sebagai teks" (VIEW-24): the station in words instead of the 3D view, of which nothing is started. */
export function TextView({ config, source }: { config: AppConfig; source: SourceControls }) {
  const { t } = useI18n();
  const floor = useFloor();
  const { retry, seeLive, seePeak } = source;
  const { kind } = useMode(config);
  const at = useStation((s) => s.station?.snapshot.sim_time ?? null);
  return (
    <ModePopoverProvider>
      <div className="app">
        <Header config={config} onRetry={retry} />
        <main className="text-view">
          <ReplayBar config={config} onLive={seeLive} onPeak={seePeak} />
          {kind === 'disconnected' ? <StaleNotice at={at} onRetry={retry} /> : null}
          <StationText config={config}>
            <div className="help-actions" role="group" aria-label={t('floor.group')}>
              {FLOORS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className="btn-small"
                  aria-pressed={f === floor}
                  onClick={() => {
                    storeFloor(f);
                    setFloor(f);
                  }}
                >
                  {t(`floor.${f}`)}
                </button>
              ))}
            </div>
            <div className="help-actions">
              <button type="button" className="btn-small" onClick={() => choose('view', '')}>
                {t('text.show3d')}
              </button>
              <ReportLink config={config} pose={noPose} />
            </div>
          </StationText>
        </main>
        <Announcer config={config} />
        <DisclaimerBar measure />
      </div>
    </ModePopoverProvider>
  );
}
