import { ExternalLink, Menu as MenuIcon, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import logoDark from '../assets/brand/logo-dark.png';
import logoLight from '../assets/brand/logo-light.png';
import { appUrl, type AppConfig } from '../config';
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
import { StationMenu } from './StationMenu';
import { ThemeMenu } from './ThemeMenu';

/** Header (DESIGN, direction B): mark (decision 132), station menu (decision 134), clock, mode chip, bell, language, theme, dashboard link. */
export function Header({ config, onFly, onRetry }: { config: AppConfig; onFly?: (target: SelectionTarget) => void; onRetry?: (() => void) | undefined }) {
  const { t, lang } = useI18n();
  const { resolved, pref } = useTheme();
  // Decision 144: the other apps know light, dark and system; "follow simulated day/night" sends what shows now.
  const theme = pref === 'sim' ? resolved : pref;
  const ref = useRef<HTMLElement>(null);
  useHeightVar(ref, '--hud-top-h');
  const [open, setOpen] = useState(false);
  /** Phones keep the bell inside the menu: its button carries the count instead. */
  const alerts = useStation((s) => s.station?.alertLog.filter((l) => !l.cleared).length ?? 0);
  /** The dashboard opens on what is on screen here. Mock mode has no counterpart there. */
  const replay = useStation((s) => String(s.replay ?? 'off'));
  const tools = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, tools, toggle);

  return (
    <header className="header" ref={ref}>
      <a className="brand" href={appUrl(config.webUrl, theme, lang)} title={t('nav.web')}>
        <span className="brand-logo">
          <img src={resolved === 'dark' ? logoDark : logoLight} alt={t('brand.logo_alt')} height={22} />
        </span>
      </a>
      <StationMenu />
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
          <a className="header-control dashboard-link" href={appUrl(config.dashboardUrl, theme, lang, config.mockMode ? undefined : replay)} aria-label={t('nav.dashboard')} title={t('nav.dashboard')}>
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
