import { Monitor, Moon, Square, Sun, type LucideIcon } from 'lucide-react';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { useTheme, type ThemePref } from '../theme/theme';
import { Menu } from './Menu';

const OPTIONS: { id: ThemePref; icon: LucideIcon; label: MessageKey }[] = [
  { id: 'light', icon: Sun, label: 'theme.light' },
  { id: 'dark', icon: Moon, label: 'theme.dark' },
  { id: 'system', icon: Monitor, label: 'theme.system' },
];

/** Decision 103: Terang / Gelap / Ikuti sistem; "follow simulated day/night" waits for the exterior (decision 109). */
export function ThemeMenu() {
  const { t } = useI18n();
  const { pref, setPref } = useTheme();
  const current = OPTIONS.find((o) => o.id === pref) ?? OPTIONS[2]!;
  const Icon = current.icon;
  return (
    <Menu
      label={t('theme.menu', { name: t(current.label) })}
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
      footer={
        <div className="menu-item" role="menuitemcheckbox" aria-checked={false} aria-disabled="true">
          <Square size={16} aria-hidden="true" />
          <span>
            {t('theme.follow_sim')}
            <span className="menu-hint-inline">{t('theme.follow_sim_hint')}</span>
          </span>
        </div>
      }
    />
  );
}
