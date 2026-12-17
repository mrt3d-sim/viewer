import { ExternalLink, Menu as MenuIcon, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import logoDark from '../assets/brand/logo-dark.png';
import logoLight from '../assets/brand/logo-light.png';
import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { useStation } from '../state/StoreProvider';
import { LanguageMenu } from '../i18n/LanguageMenu';
import type { SelectionTarget } from '../selection/selection';
import { useTheme } from '../theme/theme';
import { AlertsBell } from './AlertsBell';
import { Clock } from './Clock';
import { useHeightVar } from './heightVar';
import { useDismiss } from './Menu';
import { ModeChip } from './ModeChip';
import { ThemeMenu } from './ThemeMenu';

/** Header (DESIGN, direction B): mark, station, clock, mode chip, bell, language, theme, dashboard link. */
export function Header({ config, onFly, onRetry }: { config: AppConfig; onFly?: (target: SelectionTarget) => void; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const { resolved } = useTheme();
  const ref = useRef<HTMLElement>(null);
  useHeightVar(ref, '--hud-top-h');
  const [open, setOpen] = useState(false);
  /** Phones keep the bell inside the menu: its button carries the count instead. */
  const alerts = useStation((s) => s.station?.alertLog.filter((l) => !l.cleared).length ?? 0);
  const tools = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, tools, toggle);

  return (
    <header className="header" ref={ref}>
      <a className="brand" href={config.webUrl} title={t('nav.web')}>
        <span className="brand-logo">
          <img src={resolved === 'dark' ? logoDark : logoLight} alt={t('brand.logo_alt')} height={22} />
        </span>
        <span className="brand-title">{t('app.title')}</span>
      </a>
      <div className="station-chip">
        <span className="station-code" aria-hidden="true">
          {t('station.bhi.code')}
        </span>
        <span className="station-name">{t('station.bhi')}</span>
      </div>
      <span className="header-spacer" />
      <Clock config={config} onRetry={onRetry} />
      <div className="header-tools-wrap" ref={tools}>
        <button
          ref={toggle}
          type="button"
          className="header-control header-toggle"
          aria-label={alerts > 0 ? t('header.menu.alerts', { n: alerts }) : t('header.menu')}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X size={20} aria-hidden="true" /> : <MenuIcon size={20} aria-hidden="true" />}
          {alerts > 0 && !open ? (
            <span className="bell-count" aria-hidden="true">
              {alerts}
            </span>
          ) : null}
        </button>
        <div className="header-tools" data-open={open}>
          <ModeChip config={config} onRetry={onRetry} />
          <AlertsBell onFly={onFly} />
          <LanguageMenu />
          <ThemeMenu />
          <a className="header-control dashboard-link" href={config.dashboardUrl} aria-label={t('nav.dashboard')} title={t('nav.dashboard')}>
            <ExternalLink size={18} aria-hidden="true" />
            <span className="tool-label" aria-hidden="true">
              {t('nav.dashboard')}
            </span>
          </a>
        </div>
      </div>
    </header>
  );
}
