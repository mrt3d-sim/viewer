import { Info } from 'lucide-react';
import { useRef } from 'react';
import { DisclaimerText } from './DisclaimerText';
import { useHeightVar } from './heightVar';

export function DisclaimerChip() {
  const ref = useRef<HTMLDivElement>(null);
  useHeightVar(ref, '--disclaimer-h');
  return (
    <div className="disclaimer-chip" ref={ref}>
      <Info size={16} aria-hidden="true" />
      <DisclaimerText />
    </div>
  );
}
