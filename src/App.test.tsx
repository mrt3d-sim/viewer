import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { setFloor, storedFloor } from './scene/floors';
import type { SceneState } from './scene/StationCanvas';

const canvas = vi.hoisted((): { ready?: (scene: SceneState) => void } => ({}));
vi.mock('./scene/StationCanvas', async () => {
  const { useEffect } = await import('react');
  return {
    StationCanvas: ({ onReady }: { onReady(scene: SceneState): void }) => {
      useEffect(() => void (canvas.ready = onReady), [onReady]);
      return null;
    },
  };
});
vi.mock('./splash/LoadingScreen', () => ({ LoadingScreen: () => null }));
vi.mock('./source/useDataSource', () => ({ useDataSource: () => ({}) }));
vi.mock('./assets/stationFiles', () => ({ createStationFiles: () => ({}) }));

// The address is read when the app is loaded.
history.replaceState(null, '', '/?floor=platform');
const { App } = await import('./App');

it('the floor switch waits for the scene: the floors its camera goes through first are not said, and no key counts from them', () => {
  render(<App />);
  const said = () => screen.queryByText(/^Lantai: /)?.textContent;
  const pageUp = () => {
    fireEvent.keyDown(document.body, { key: 'PageUp' });
    return [location.search, storedFloor()];
  };
  act(() => setFloor('concourse'));
  expect(said()).toBeUndefined();
  expect(pageUp()).toEqual(['?floor=platform', null]);

  act(() => setFloor('platform'));
  act(() => canvas.ready!({ mode: 'manifest', whole: false, lateFailed: false, crowd: null, vehicles: null }));
  expect(said()).toBe('Lantai: Peron');
  expect(pageUp()).toEqual(['?floor=concourse', 'concourse']);
});
