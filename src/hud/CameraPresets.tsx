import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { PresetId } from '../camera/presets';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';

const OPTIONS: { id: PresetId; label: MessageKey }[] = [
  { id: 'overview', label: 'camera.overview' },
  { id: 'concourse', label: 'camera.concourse' },
  { id: 'platform', label: 'camera.platform' },
];

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
/** The views behind the "more" select: demo incident, paid area, details, the six entrances, the scissors crossing. */
const MORE: PresetId[] = [
  'incident',
  'paid',
  'wide-gate',
  'benches',
  'lift',
  ...LETTERS.map((l) => `ent-${l.toLowerCase()}` as PresetId),
  'scissors',
];
const MORE_LABEL: Partial<Record<PresetId, MessageKey>> = {
  incident: 'camera.incident',
  paid: 'camera.paid',
  'wide-gate': 'camera.wide_gate',
  benches: 'camera.benches',
  lift: 'camera.lift',
  scissors: 'camera.scissors',
};

export function CameraPresets({ preset, onPreset }: { preset: PresetId; onPreset(p: PresetId): void }) {
  const { t } = useI18n();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = OPTIONS.findIndex((o) => o.id === preset);
  const more = MORE.includes(preset) ? preset : undefined;

  const label = (id: PresetId): string => {
    const key = MORE_LABEL[id];
    return key ? t(key) : t('camera.ent', { letter: id.slice(-1).toUpperCase() });
  };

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
    <div className="camera-presets">
      <div role="radiogroup" aria-label={t('camera.group')} onKeyDown={onKeyDown} className="camera-pills">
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
      <select
        aria-label={t('camera.more')}
        className="pill camera-more"
        data-active={more !== undefined}
        value=""
        onChange={(e) => {
          if (e.target.value) onPreset(e.target.value as PresetId);
        }}
      >
        <option value="" disabled hidden>
          {more ? label(more) : t('camera.more')}
        </option>
        {MORE.map((id) => (
          <option key={id} value={id}>
            {label(id)}
          </option>
        ))}
      </select>
    </div>
  );
}
