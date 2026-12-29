import type { RootState } from '@react-three/fiber';
import type { Group } from 'three';
import { logError } from '../errors/logError';
import { programsReady, startPrograms } from './warmUp';

/** Shows what comes after the first picture once its programs are there; returns how to take it away again. */
export function later<T extends { group: Group; dispose(): void }>(name: string, get: () => RootState, coming: Promise<T | null>, show: (made: T | null) => void): () => void {
  let live = true;
  coming.then(
    async (made) => {
      if (!made || !live) return;
      const { gl, scene, camera } = get();
      startPrograms(gl, made.group, camera, scene);
      await programsReady(gl);
      if (live) show(made);
    },
    (error: unknown) => logError(name, error),
  );
  return () => {
    live = false;
    show(null);
    coming.then((made) => made?.dispose(), () => undefined);
  };
}
