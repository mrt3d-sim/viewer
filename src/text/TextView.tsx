import { useEffect } from 'react';
import { choose } from '../a11y/choices';
import type { AppConfig } from '../config';
import { DisclaimerBar } from '../hud/DisclaimerBar';
import { Header } from '../hud/Header';
import { ModePopoverProvider } from '../hud/ModePopover';
import { ReplayBar } from '../hud/ReplayBar';
import { ReportLink } from '../hud/ReportLink';
import { useI18n } from '../i18n/I18nProvider';
import { FLOORS, setFloor, storedFloor, storeFloor, useFloor } from '../scene/floors';
import type { SourceControls } from '../source/useDataSource';
import { Announcer } from './Announcer';
import { StationText, TITLE_ID } from './StationText';

const noPose = () => null;

/** "Tampilan 3D sebagai teks" (VIEW-24): the station in words instead of the 3D view, of which nothing is started. */
export function TextView({ config, source, instead }: { config: AppConfig; source: SourceControls; /** The 3D view was there until now. */ instead: boolean }) {
  const { t } = useI18n();
  const floor = useFloor();
  const { retry, opened, seeLive, seePeak } = source;
  useEffect(opened, [opened]);
  // The switch that was pressed has gone with the 3D view.
  useEffect(() => {
    if (instead) document.getElementById(TITLE_ID)?.focus();
  }, [instead]);
  useEffect(() => {
    const first = config.floor ?? storedFloor();
    if (first) setFloor(first);
  }, [config]);
  return (
    <ModePopoverProvider>
      <div className="app">
        <Header config={config} onRetry={retry} />
        <main className="text-view">
          <ReplayBar config={config} onLive={seeLive} onPeak={seePeak} />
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
