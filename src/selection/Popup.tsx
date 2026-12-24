import {
  ArrowUpDown,
  CircleCheck,
  DoorOpen,
  Footprints,
  MoveUpRight,
  OctagonX,
  Ticket,
  TrainFront,
  User,
  Users,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { Snapshot } from '../contracts/types';
import { StatusBadge } from '../hud/StatusBadge';
import { Figures } from '../i18n/Figures';
import { useI18n } from '../i18n/I18nProvider';
import { resolveMsg } from '../i18n/message';
import { useStation } from '../state/StoreProvider';
import { registerPopupElement } from './popupDom';
import { facilityPopup, trainPopup, type PopupModel, type PopupRow, type RowIcon } from './popupModels';
import { targetKey, type SelectionTarget } from './selection';
import { useSelectionStore } from './SelectionProvider';

const HIGHLIGHT_MS = 600;

export const HEADER_ICON: Record<PopupModel['icon'], LucideIcon> = {
  train: TrainFront,
  escalator: MoveUpRight,
  stair: Footprints,
  lift: ArrowUpDown,
  gate_array: Ticket,
  platform_screen_doors: DoorOpen,
};

export const ROW_ICON: Record<RowIcon, LucideIcon> = {
  'crowd-normal': User,
  'crowd-busy': Users,
  'crowd-crowded': UsersRound,
  'in-service': CircleCheck,
  'out-of-service': OctagonX,
};

function RowValue({ row, text }: { row: PopupRow; text: string }) {
  if (row.status && row.icon) return <StatusBadge tone={row.status} icon={ROW_ICON[row.icon]} label={text} />;
  if (row.key) {
    return (
      <span className="popup-stat">
        <Figures text={text} />
      </span>
    );
  }
  return <span className={row.num ? 'num' : undefined}>{text}</span>;
}

/** Popup body as a plain component (testable outside the Canvas). */
export function PopupCard({ model, onClose }: { model: PopupModel; onClose(): void }) {
  const { t, lang } = useI18n();
  const titleId = useId();
  const Icon = HEADER_ICON[model.icon];
  const cells = useRef(new Map<string, HTMLElement>());
  const prev = useRef<{ lang: string; values: Map<string, string> } | null>(null);
  const timers = useRef(new Map<HTMLElement, ReturnType<typeof setTimeout>>());
  const texts = model.rows.map((r) => resolveMsg(t, r.value));

  useLayoutEffect(() => {
    const values = new Map(model.rows.map((r, i) => [r.label as string, texts[i] ?? '']));
    const before = prev.current;
    if (before && before.lang === lang) {
      for (const [label, value] of values) {
        const el = cells.current.get(label);
        const old = before.values.get(label);
        if (!el || old === undefined || old === value) continue;
        el.removeAttribute('data-changed');
        void el.offsetWidth;
        el.setAttribute('data-changed', 'true');
        clearTimeout(timers.current.get(el));
        timers.current.set(
          el,
          setTimeout(() => el.removeAttribute('data-changed'), HIGHLIGHT_MS),
        );
      }
    }
    prev.current = { lang, values };
  });

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending.values()) clearTimeout(id);
    };
  }, []);

  return (
    <section className="popup-card" aria-labelledby={titleId}>
      <header className="popup-header">
        <Icon size={20} aria-hidden="true" />
        <h2 id={titleId} className="popup-title">
          {resolveMsg(t, model.title)}
        </h2>
        <button type="button" className="popup-close" aria-label={t('popup.close')} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <dl className="popup-grid">
        {model.rows.map((row, i) => (
          <div key={row.label} className="popup-row" data-key={row.key ? 'true' : undefined}>
            <dt>{t(row.label)}</dt>
            <dd
              ref={(el) => {
                if (el) cells.current.set(row.label, el);
                else cells.current.delete(row.label);
              }}
            >
              <RowValue row={row} text={texts[i] ?? ''} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function modelFor(s: Snapshot, target: SelectionTarget): PopupModel | null {
  switch (target.kind) {
    case 'train':
      return trainPopup(s, target.id);
    case 'platform':
      return null;
    case 'facility':
      return facilityPopup(s, target.id);
  }
}

/** One open popup: live model from the store, positioned per frame by PopupTracker (VIEW-05…08). */
export function Popup({ target }: { target: SelectionTarget }) {
  const snapshot = useStation((s) => s.station?.snapshot ?? null);
  const selection = useSelectionStore();
  const key = targetKey(target);
  const model = useMemo(() => (snapshot ? modelFor(snapshot, target) : null), [snapshot, target]);
  const anchor = useRef<HTMLDivElement>(null);
  const register = useCallback(
    (el: HTMLDivElement | null) => {
      anchor.current = el;
      registerPopupElement(key, el);
    },
    [key],
  );
  const onClose = useCallback(() => selection.dispatch({ type: 'close', key }), [selection, key]);
  // Closed from within, by its button or Esc: the focus goes back to where it was when the popup opened.
  useLayoutEffect(() => {
    const from = document.activeElement;
    const el = anchor.current;
    return () => {
      if (el?.contains(document.activeElement) && from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
  }, []);
  if (!model) return null;
  return (
    <div className="popup-anchor" ref={register} data-target={key}>
      <svg className="popup-leader" aria-hidden="true">
        <line className="popup-leader-halo" />
        <line />
      </svg>
      <span className="popup-dot" aria-hidden="true" />
      <div className="popup-box">
        <PopupCard model={model} onClose={onClose} />
      </div>
    </div>
  );
}
