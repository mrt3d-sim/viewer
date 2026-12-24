import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { AsText, ErrorPanel } from './ErrorPanel';
import { logError } from './logError';

interface Props {
  children: ReactNode;
  /** Called once when the scene is replaced by the fallback. */
  onFail?: () => void;
}

/**
 * Keeps a render error or a lost WebGL context inside the scene area: the scene is swapped for a
 * localized message while the HUD, disclaimer, toasts and popups, all siblings, stay mounted.
 */
export function SceneBoundary({ children, onFail }: Props) {
  const slot = useRef<HTMLDivElement>(null);
  const onFailRef = useRef(onFail);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    onFailRef.current = onFail;
  }, [onFail]);

  const fail = useCallback((error: unknown) => {
    logError('scene', error);
    onFailRef.current?.();
  }, []);

  useEffect(() => {
    const el = slot.current;
    if (!el || lost) return;
    // webglcontextlost does not bubble; a capture listener on the slot still sees it on the canvas.
    const onLost = () => {
      fail(new Error('WebGL context lost'));
      setLost(true);
    };
    el.addEventListener('webglcontextlost', onLost, true);
    return () => el.removeEventListener('webglcontextlost', onLost, true);
  }, [lost, fail]);

  const fallback = (
    <div className="scene-fallback">
      <ErrorPanel titleKey="error.scene.title" bodyKey="error.scene.body">
        <AsText />
      </ErrorPanel>
    </div>
  );

  return (
    <div className="scene-boundary" ref={slot}>
      {lost ? (
        fallback
      ) : (
        <ErrorBoundary fallback={fallback} onError={fail}>
          {children}
        </ErrorBoundary>
      )}
    </div>
  );
}
