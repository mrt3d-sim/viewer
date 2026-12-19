import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import { LoadingScreen } from './LoadingScreen';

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
}

function ui(onDone: () => void, o: Opts) {
  return (
    <I18nProvider initialLang="id">
      <LoadingScreen
        progress={o.progress ?? 0}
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

  it('shows progress text and is not skippable', () => {
    mount({ progress: 0.64 });
    expect(screen.getByText('Memuat stasiun… 64 %')).toBeTruthy();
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

  it('plays outro then onDone once ready', () => {
    const { onDone, rerenderWith } = mount();
    act(() => fake().emit('load'));
    act(() => fake().emit('complete'));
    rerenderWith({ ready: true, progress: 1 });
    act(() => fake().emit('loop'));
    expect(lastSegment()).toBe('120,135');
    expect(fake().setLoop).toHaveBeenLastCalledWith(false);
    expect(onDone).not.toHaveBeenCalled();
    act(() => fake().emit('complete'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('ready during intro goes to outro after intro completes', () => {
    const { onDone, rerenderWith } = mount();
    act(() => fake().emit('load'));
    rerenderWith({ ready: true, progress: 1 });
    expect(onDone).not.toHaveBeenCalled();
    act(() => fake().emit('complete'));
    expect(lastSegment()).toBe('120,135');
    expect(fake().setFrame).toHaveBeenLastCalledWith(120);
    act(() => fake().emit('complete'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('hard cap calls onDone 20 s after mount, once', () => {
    const { onDone } = mount();
    act(() => void vi.advanceTimersByTime(19999));
    expect(onDone).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(5000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('reduced motion: static frame 72, no loop, done 200 ms after ready', () => {
    const { onDone, rerenderWith } = mount({ reducedMotion: true, progress: 0.3 });
    expect(lastProps().autoplay).toBe(false);
    act(() => fake().emit('load'));
    expect(fake().setFrame).toHaveBeenCalledWith(72);
    expect(fake().play).not.toHaveBeenCalled();
    expect(screen.getByText('Memuat stasiun… 30 %')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1000));
    expect(onDone).not.toHaveBeenCalled();
    rerenderWith({ reducedMotion: true, ready: true, progress: 1 });
    act(() => void vi.advanceTimersByTime(199));
    expect(onDone).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
