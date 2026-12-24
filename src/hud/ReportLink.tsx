import { ExternalLink } from 'lucide-react';
import type { CameraPose } from '../camera/presets';
import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { getFloor } from '../scene/floors';
import { useStationStore } from '../state/StoreProvider';
import { useLinkTheme } from '../theme/theme';
import { reportUrl } from './report';

/** "Laporkan tampilan ini" (VIEW-23): the feedback form of `web`, in a new tab, with what is on screen at that moment. */
export function ReportLink({ config, pose }: { config: AppConfig; pose(): CameraPose | null }) {
  const { t, lang } = useI18n();
  const theme = useLinkTheme();
  const store = useStationStore();
  // Written to the element when it appears and again on every press: a middle click, the context menu (also by keyboard) and Enter take it from there.
  const aim = (link: HTMLAnchorElement | null) => {
    if (link) link.href = reportUrl(config, theme, lang, { floor: getFloor(), pose: pose(), snapshot: store.getState().station?.snapshot ?? null });
  };
  return (
    <a ref={aim} className="btn-small" target="_blank" rel="noopener" onPointerDown={(e) => aim(e.currentTarget)} onContextMenu={(e) => aim(e.currentTarget)} onClick={(e) => aim(e.currentTarget)}>
      {t('help.report')}
      <ExternalLink size={14} aria-hidden="true" />
      <span className="sr-only">({t('help.new_tab')})</span>
    </a>
  );
}
