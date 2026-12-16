import { Check, Film, Loader, Pause, WifiOff } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import logo from '../assets/brand/logo-white.png';
import type { AppConfig } from '../config';
import { LanguageToggle } from '../i18n/LanguageToggle';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import type { ConnectionStatus } from '../state/store';
import { useStation } from '../state/StoreProvider';
import { StatusBadge, type Tone } from './StatusBadge';

const CONNECTION: Record<ConnectionStatus, { tone: Tone; icon: LucideIcon; label: MessageKey }> = {
  connected: { tone: 'ok', icon: Check, label: 'conn.connected' },
  disconnected: { tone: 'bad', icon: WifiOff, label: 'conn.disconnected' },
  connecting: { tone: 'info', icon: Loader, label: 'conn.connecting' },
  mock: { tone: 'info', icon: Film, label: 'conn.mock' },
};

export function SignBand({ config }: { config: AppConfig }) {
  const { t } = useI18n();
  const clock = useStation((s) => s.station?.snapshot.clock ?? null);
  const simTime = useStation((s) => s.station?.snapshot.sim_time ?? null);
  const connection = useStation((s) => s.connection);
  const conn = CONNECTION[connection];
  // The rate the clock moves at on screen: a recording plays the simulation back mockRate times faster.
  const speed = (clock?.multiplier ?? 1) * (config.mockMode ? config.mockRate : 1);

  return (
    <div className="sign-band">
      <div className="sign-brand">
        <img src={logo} alt={t('brand.logo_alt')} height={20} />
        <span className="sign-divider" aria-hidden="true" />
        <span className="sign-title">{t('app.title')}</span>
      </div>
      <div className="sign-status">
        <span>{t('hud.sim_time')}</span>
        <span className="sign-clock">{simTime ?? '--:--:--'}</span>
        {clock ? (
          <>
            <span className="sign-num" title={t('hud.speed_label', { n: speed })}>
              <span className="sr-only">{t('hud.speed_label', { n: speed })}</span>
              <span aria-hidden="true">{t('hud.speed', { n: speed })}</span>
            </span>
            <span>{t(`daytype.${clock.day_type}`)}</span>
            {clock.paused ? (
              <span className="sign-paused">
                <Pause size={14} aria-hidden="true" />
                {t('hud.paused')}
              </span>
            ) : null}
          </>
        ) : null}
        <StatusBadge tone={conn.tone} icon={conn.icon} label={t(conn.label)} dot />
      </div>
      <nav className="sign-nav" aria-label={t('nav.group')}>
        <a className="sign-link" href={config.webUrl}>
          {t('nav.web')}
        </a>
        <a className="sign-link" href={config.dashboardUrl}>
          {t('nav.dashboard')}
        </a>
        <LanguageToggle />
      </nav>
    </div>
  );
}
