import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { AppConfig } from '../config';
import { Hud } from '../hud/Hud';
import { I18nProvider } from '../i18n/I18nProvider';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { AppBoundary } from './AppBoundary';
import { LOG_TAG } from './logError';
import { SceneBoundary } from './SceneBoundary';

const config: AppConfig = {
  apiBaseUrl: 'http://api',
  wsUrl: 'ws://api',
  assetsBaseUrl: '/assets',
  webUrl: 'http://web',
  dashboardUrl: 'http://dash',
  authUrl: '',
  mockMode: false,
  mockRate: 1,
  testHooks: false,
  capture: false,
  pmFixture: false,
  focus: null,
  floor: null,
  world: false,
  cinema: false,
  replay: null,
  version: 'dev',
};

function Boom(): never {
  throw new Error('scene child exploded');
}

const TOUR = { open: false, start: () => undefined, close: () => undefined, onStep: () => undefined };
const HUD_PROPS = { current: 'overview', preset: 'overview', orbiting: false, command: () => undefined, pose: () => null, onPreset: () => undefined, onFly: () => undefined, worlds: { seeLive: () => undefined, seePeak: () => undefined }, tour: TOUR } as const;

function Shell({ children, onFail }: { children: React.ReactNode; onFail?: () => void }) {
  return (
    <I18nProvider initialLang="id">
      <StoreProvider store={createStationStore()}>
        <SceneBoundary onFail={onFail}>{children}</SceneBoundary>
        <SelectionProvider store={createSelectionStore()}>
          <Hud config={config} {...HUD_PROPS} />
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>
  );
}

function tagged(spy: MockInstance): number {
  return spy.mock.calls.filter((c) => c[0] === LOG_TAG).length;
}

let errorSpy: MockInstance;
beforeEach(() => {
  localStorage.clear();
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => errorSpy.mockRestore());

describe('SceneBoundary', () => {
  it('a throwing scene child shows the localized fallback; HUD and disclaimer stay', () => {
    const onFail = vi.fn();
    render(
      <Shell onFail={onFail}>
        <Boom />
      </Shell>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(id['error.scene.title']);
    expect(screen.getByRole('button', { name: id['error.reload'] })).toBeTruthy();
    const bar = document.querySelector('.disclaimer-bar') as HTMLElement;
    expect(bar).toHaveTextContent(id['disclaimer.id']);
    expect(bar).not.toHaveTextContent(en['disclaimer.en']);
    expect(document.querySelector('.header')).not.toBeNull();
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(tagged(errorSpy)).toBe(1);
  });

  it('offers the station in words', () => {
    const sharePref = vi.fn();
    vi.stubGlobal('sharePref', sharePref);
    render(
      <Shell>
        <Boom />
      </Shell>,
    );
    fireEvent.click(screen.getByRole('button', { name: id['error.scene.text'] }));
    expect(sharePref).toHaveBeenCalledWith('view', 'text');
    vi.unstubAllGlobals();
  });

  it('fallback follows the language toggle', () => {
    render(
      <Shell>
        <Boom />
      </Shell>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: en['lang.en'] }));
    expect(screen.getByRole('alert')).toHaveTextContent(en['error.scene.title']);
    expect(screen.getByRole('button', { name: en['error.reload'] })).toBeTruthy();
  });

  it('webglcontextlost on the scene canvas shows the fallback', () => {
    const onFail = vi.fn();
    render(
      <Shell onFail={onFail}>
        <canvas data-testid="gl" />
      </Shell>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => {
      screen.getByTestId('gl').dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(id['error.scene.title']);
    expect(screen.queryByTestId('gl')).toBeNull();
    expect(document.querySelector('.disclaimer-bar')).toHaveTextContent(id['disclaimer.id']);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(tagged(errorSpy)).toBe(1);
  });
});

describe('AppBoundary', () => {
  it('last resort keeps the disclaimer and offers reload', () => {
    render(
      <AppBoundary>
        <Boom />
      </AppBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(id['error.app.title']);
    expect(screen.getByRole('button', { name: id['error.reload'] })).toBeTruthy();
    const bar = document.querySelector('.disclaimer-bar') as HTMLElement;
    expect(bar).toHaveTextContent(id['disclaimer.id']);
    expect(bar).not.toHaveTextContent(en['disclaimer.en']);
    expect(tagged(errorSpy)).toBe(1);
  });
});
