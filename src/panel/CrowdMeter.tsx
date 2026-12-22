import type { CrowdLevel } from '../contracts/types';
import { ROW_ICON } from '../selection/Popup';
import { CROWD_STATUS } from '../selection/popupModels';
import { formatPercent } from '../selection/format';
import { Figures } from '../i18n/Figures';
import { useI18n } from '../i18n/I18nProvider';

/** DESIGN "Crowd meter": 8 px bar, ticks at 60 % and 85 %, value and word to its right (NFR-22). */
export function CrowdMeter({ occupancy, level }: { occupancy: number; level: CrowdLevel }) {
  const { t } = useI18n();
  const Icon = ROW_ICON[`crowd-${level}`];
  const pct = Math.min(100, Math.max(0, Math.round(occupancy * 100)));
  return (
    <div className="crowd-meter" data-level={level}>
      <div className="crowd-meter-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('popup.occupancy')}>
        <div className="crowd-meter-fill" style={{ width: `${pct}%` }} />
        <span className="crowd-meter-tick" style={{ left: '60%' }} aria-hidden="true" />
        <span className="crowd-meter-tick" style={{ left: '85%' }} aria-hidden="true" />
      </div>
      <span className="crowd-meter-read" data-tone={CROWD_STATUS[level]}>
        <Icon size={16} aria-hidden="true" />
        <span>
          <Figures text={formatPercent(occupancy)} />
        </span>
        <span aria-hidden="true">·</span>
        <span>{t(`crowd.${level}`)}</span>
      </span>
    </div>
  );
}
