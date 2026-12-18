import { Monitor, Moon, Sun, SunMoon, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { setSimDay, useTheme, type ThemePref } from '../theme/theme';
import { minuteOf, SUNRISE_MIN, SUNSET_MIN } from '../scene/timeOfDay';
import { useStation } from '../state/StoreProvider';
import { Menu } from './Menu';

const OPTIONS: { id: ThemePref; icon: LucideIcon; label: MessageKey }[] = [
  { id: 'light', icon: Sun, label: 'theme.light' },
  { id: 'dark', icon: Moon, label: 'theme.dark' },
  { id: 'system', icon: Monitor, label: 'theme.system' },
  { id: 'sim', icon: SunMoon, label: 'theme.follow_sim' },
];

/** Feeds simulated sunrise / sunset (D1) to the "follow simulated day/night" theme; re-renders only when it flips. */
function useSimDay(): void {
  const day = useStation((s) => {
    const m = minuteOf(s.station?.snapshot.sim_time);
    return m === null ? null : m >= SUNRISE_MIN && m < SUNSET_MIN;
  });
  useEffect(() => {
    if (day !== null) setSimDay(day);
  }, [day]);
}

/** Decision 103: Terang / Gelap / Ikuti sistem, and "Ikuti siang/malam simulasi" (decision 109, off by default). */
export function ThemeMenu() {
  const { t } = useI18n();
  useSimDay();
  const { pref, setPref } = useTheme();
  const current = OPTIONS.find((o) => o.id === pref) ?? OPTIONS[2]!;
  const Icon = current.icon;
  return (
    <Menu
      label={t('theme.menu', { name: t(current.label) })}
      tip
      triggerClass="header-control theme-button"
      trigger={
        <>
          <Icon size={18} aria-hidden="true" />
          <span className="tool-label" aria-hidden="true">
            {t(current.label)}
          </span>
        </>
      }
      items={OPTIONS.map((o) => ({ id: o.id, label: t(o.label), icon: <o.icon size={16} aria-hidden="true" /> }))}
      value={pref}
      onSelect={setPref}
    />
  );
}
