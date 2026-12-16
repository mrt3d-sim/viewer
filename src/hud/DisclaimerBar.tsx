import { Info } from 'lucide-react';
import { useRef } from 'react';
import { DisclaimerText } from './DisclaimerText';
import { useHeightVar } from './heightVar';

/** NFR-10: full-width opaque bar on the bottom edge, top layer; `measure` publishes its height for HUD clearance. */
export function DisclaimerBar({ measure = false }: { measure?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useHeightVar(ref, measure ? '--disclaimer-h' : null);
  return (
    <footer className="disclaimer-bar" ref={ref}>
      <Info size={14} aria-hidden="true" />
      <DisclaimerText />
    </footer>
  );
}
