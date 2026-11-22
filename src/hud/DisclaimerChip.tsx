import { Info } from 'lucide-react';
import { DisclaimerText } from './DisclaimerText';

export function DisclaimerChip() {
  return (
    <div className="disclaimer-chip">
      <Info size={16} aria-hidden="true" />
      <DisclaimerText />
    </div>
  );
}
