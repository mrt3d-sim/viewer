import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import type { LoadStep } from '../assets/useStationAssets';
import { FADE_MS, LoadingScreen, overall } from './LoadingScreen';

type Listener = () => void;
class FakeLottie {
  isLoaded = false;
  listeners = new Map<string, Set<Listener>>();
  setFrame = vi.fn();
  setSegment = vi.fn();
  setLoop = vi.fn();
  play = vi.fn();
  addEventListener(type: string, cb: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(cb);
  }
  removeEventListener(type: string, cb: Listener) {
    this.listeners.get(type)?.delete(cb);
  }
  emit(type: string) {
    if (type === 'load') this.isLoaded = true;
    for (const cb of [...(this.listeners.get(type) ?? [])]) cb();
  }
}

const h = vi.hoisted(() => ({ props: [] as Record<string, unknown>[], fake: null as unknown }));
const fake = () => h.fake as FakeLottie;
const lastProps = () => h.props[h.props.length - 1] ?? {};

vi.mock('@lottiefiles/dotlottie-react', async () => {
  const React = await import('react');
  return {
    setWasmUrl: vi.fn(),
    DotLottieReact: (props: Record<string, unknown>) => {
      h.props.push(props);
      const cb = props.dotLottieRefCallback as ((d: unknown) => void) | undefined;
      const segment = props.segment as [number, number] | undefined;
      React.useEffect(() => {
        if (segment) (h.fake as FakeLottie).setSegment(segment[0], segment[1]);
      }, [segment]);
      React.useEffect(() => {
        cb?.(h.fake);
        return () => cb?.(null);
      }, [cb]);
      return React.createElement('canvas', { 'data-testid': 'lottie' });
    },
  };
});

interface Opts {
  progress?: number;
  ready?: boolean;
  reducedMotion?: boolean;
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
        reducedMotion={o.reducedMotion ?? false}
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

const lastSegment = () => fake().setSegment.mock.calls.at(-1)?.join(',');

beforeEach(() => {
  vi.useFakeTimers();
  h.props.length = 0;
  h.fake = new FakeLottie();
});
afterEach(() => vi.useRealTimers());

describe('LoadingScreen', () => {
  it('is a busy region labelled Memuat, pins the disclaimer, hides the animation', () => {
    mount();
    const region = screen.getByLabelText(id['splash.loading']);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText(id['disclaimer.id'])).toBeTruthy();
    expect(screen.queryByText(id['disclaimer.en'])).toBeNull();
    expect(screen.getByTestId('lottie').closest('[aria-hidden="true"]')).not.toBeNull();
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

  it('plays intro, then loops while not ready', () => {
    mount();
    expect(lastProps().segment).toEqual([0, 72]);
    expect(lastProps().loop).toBe(false);
    act(() => fake().emit('load'));
    act(() => fake().emit('complete'));
    expect(lastSegment()).toBe('72,120');
    expect(fake().setLoop).toHaveBeenCalledWith(true);
    expect(fake().play).toHaveBeenCalled();
  });

  it('leaves as soon as the scene is ready, also in the middle of the intro or without the animation', () => {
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

  it('reduced motion: static frame 72, no loop', () => {
    mount({ reducedMotion: true });
    expect(lastProps().autoplay).toBe(false);
    act(() => fake().emit('load'));
    expect(fake().setFrame).toHaveBeenCalledWith(72);
    act(() => fake().emit('complete'));
    expect(fake().play).not.toHaveBeenCalled();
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
