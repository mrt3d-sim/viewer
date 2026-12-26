import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import type { LoadStep } from '../assets/useStationAssets';
import { FADE_MS, LoadingScreen, overall } from './LoadingScreen';

/** What the browser shows before React: LoadingScreen takes the drawing from there when it is loaded. */
const { begun } = vi.hoisted(() => {
  const html = process.getBuiltinModule('node:fs').readFileSync('index.html', 'utf8');
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)![1]!;
  document.querySelector('.splash-mark')!.getAnimations = () => [{ startTime: 40 } as Animation];
  return { begun: 40 };
});

interface Opts {
  progress?: number;
  ready?: boolean;
  step?: LoadStep['step'];
  failed?: boolean;
  onRetry?: () => void;
}

function ui(onDone: () => void, o: Opts) {
  return (
    <I18nProvider initialLang="id">
      <LoadingScreen
        step={o.step ?? 'download'}
        progress={o.progress ?? 0}
        failed={o.failed ?? false}
        onRetry={o.onRetry ?? (() => undefined)}
        ready={o.ready ?? false}
        onDone={onDone}
      />
    </I18nProvider>
  );
}

function mount(o: Opts = {}) {
  const onDone = vi.fn();
  const view = render(ui(onDone, o));
  return { onDone, rerenderWith: (n: Opts) => view.rerender(ui(onDone, n)), ...view };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('LoadingScreen', () => {
  it('goes on with the drawing of index.html where that one stands', () => {
    const drawing = document.querySelector('.splash-mark')!;
    const goesOn = { startTime: null };
    Element.prototype.getAnimations = () => [goesOn as unknown as Animation];
    const { container, rerenderWith } = mount();
    expect(container.querySelector('.splash-mark')!.innerHTML).toBe(drawing.innerHTML);
    expect(container.querySelectorAll('.splash-mark svg')).toHaveLength(6);
    expect(goesOn.startTime).toBe(begun);
    // React has cleared the page by then: after a failure it begins anew.
    document.getElementById('root')!.remove();
    goesOn.startTime = null;
    rerenderWith({ failed: true });
    expect(container.querySelector('.splash-mark')).toBeNull();
    rerenderWith({});
    expect(container.querySelectorAll('.splash-mark svg')).toHaveLength(6);
    expect(goesOn.startTime).toBeNull();
  });

  it('is a busy region labelled Memuat, pins the disclaimer, hides the animation', () => {
    mount();
    const region = screen.getByLabelText(id['splash.loading']);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText(id['disclaimer.id'])).toBeTruthy();
    expect(screen.queryByText(id['disclaimer.en'])).toBeNull();
    expect(document.querySelector('.splash-mark')!.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('.splash-disclaimer')).not.toBeNull();
  });

  it('names the step to screen readers, the figure through the bar, and is not skippable', () => {
    const { rerenderWith } = mount({ progress: 0.64 });
    expect(screen.getByRole('status').textContent).toBe(id['splash.download']);
    expect(screen.getByText('64 %').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('64');
    rerenderWith({ step: 'warm', progress: 0.9 });
    expect(screen.getByRole('status').textContent).toBe(id['splash.warm']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('leaves as soon as the scene is ready, also in the middle of the drawing', () => {
    const { onDone, rerenderWith } = mount();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onDone, 'no time limit: an empty scene is never shown').not.toHaveBeenCalled();
    rerenderWith({ ready: true, progress: 1 });
    expect(document.querySelector('.splash')?.hasAttribute('data-leaving')).toBe(true);
    act(() => void vi.advanceTimersByTime(FADE_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('a failure says so, tries again, and offers the station in words', () => {
    const onRetry = vi.fn();
    const sharePref = vi.fn();
    vi.stubGlobal('sharePref', sharePref);
    mount({ failed: true, onRetry });
    expect(screen.getByRole('alert').textContent).toContain(id['error.load.title']);
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: id['error.retry'] }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: id['error.scene.text'] }));
    expect(sharePref).toHaveBeenCalledWith('view', 'text');
    vi.unstubAllGlobals();
  });
});

describe('overall', () => {
  it('runs from 0 to 1 over the three steps without a jump back', () => {
    const steps: LoadStep['step'][] = ['download', 'decode', 'warm'];
    const values = steps.flatMap((step) => [0, 0.5, 1].map((done) => overall({ step, done })));
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(1);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });
});
