import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { PresetId } from '../camera/presets';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';

const OPTIONS: { id: PresetId; label: MessageKey }[] = [
  { id: 'overview', label: 'camera.overview' },
  { id: 'concourse', label: 'camera.concourse' },
  { id: 'platform', label: 'camera.platform' },
];

export function CameraPresets({ preset, onPreset }: { preset: PresetId; onPreset(p: PresetId): void }) {
  const { t } = useI18n();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = OPTIONS.findIndex((o) => o.id === preset);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const i = (Math.max(selected, 0) + dir + OPTIONS.length) % OPTIONS.length;
    const next = OPTIONS[i];
    if (!next) return;
    onPreset(next.id);
    refs.current[i]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={t('camera.group')} onKeyDown={onKeyDown} className="camera-presets">
      {OPTIONS.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === selected}
          tabIndex={i === Math.max(selected, 0) ? 0 : -1}
          onClick={() => onPreset(o.id)}
          className="pill"
        >
          {t(o.label)}
        </button>
      ))}
    </div>
  );
}
