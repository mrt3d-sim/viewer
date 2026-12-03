import { useI18n } from '../i18n/I18nProvider';
import { ROW_ICON } from '../selection/Popup';
import { CROWD_STATUS } from '../selection/popupModels';
import { useStation } from '../state/StoreProvider';
import { StatusBadge } from './StatusBadge';

/** Always-visible crowd level per platform, icon + word (decision 74, NFR-22); popups are placed clear of it. */
export function CrowdLabels() {
  const { t } = useI18n();
  const platforms = useStation((s) => s.station?.snapshot.platforms) ?? [];
  // Always mounted: the popup tracker finds and observes it once, before the first snapshot fills it.
  return (
    <section className="crowd-labels" aria-label={t('hud.crowd.group')} hidden={platforms.length === 0}>
      <dl>
        {[...platforms]
          .sort((a, b) => a.track - b.track)
          .map((p) => (
            <div key={p.track} className="crowd-label">
              <dt>{t('hud.crowd.track', { track: p.track })}</dt>
              <dd>
                <StatusBadge tone={CROWD_STATUS[p.crowd_level]} icon={ROW_ICON[`crowd-${p.crowd_level}`]} label={t(`crowd.${p.crowd_level}`)} />
              </dd>
            </div>
          ))}
      </dl>
    </section>
  );
}
