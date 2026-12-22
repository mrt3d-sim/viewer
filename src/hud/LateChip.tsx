import { Armchair, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StationFiles } from '../assets/stationFiles';
import { lateUrls } from '../assets/useStationAssets';
import { useI18n } from '../i18n/I18nProvider';

/** Share of the late files that is here, 0..1. */
function useLateProgress(files: StationFiles): number {
  const [done, setDone] = useState(0);
  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    void files.manifest().then((m) => {
      if (!live || !m) return;
      const urls = lateUrls(m);
      const total = urls.reduce((sum, url) => sum + m.bytes[url]!, 0);
      const read = (): void => setDone(Math.floor((100 * files.received(urls)) / Math.max(1, total)) / 100);
      read();
      off = files.onReceive(read);
    }, () => undefined);
    return () => {
      live = false;
      off?.();
    };
  }, [files]);
  return done;
}

/** The scene is open while its people and furniture still load: says so, and offers a retry when they did not come. */
export function LateChip({ files, failed, onRetry }: { files: StationFiles; failed: boolean; onRetry(): void }) {
  const { t } = useI18n();
  const pct = Math.min(100, Math.round(useLateProgress(files) * 100));
  return (
    <div className="late-chip">
      <Armchair size={16} aria-hidden="true" />
      <span role="status">{t(failed ? 'scene.late.failed' : 'scene.late')}</span>
      {failed ? (
        <button type="button" className="btn-small" onClick={onRetry}>
          <RotateCw size={14} aria-hidden="true" />
          {t('error.retry')}
        </button>
      ) : (
        <span className="late-chip-pct num" aria-hidden="true">
          {pct} %
        </span>
      )}
    </div>
  );
}
