import { Info } from 'lucide-react';
import { DisclaimerText } from './DisclaimerText';

export function DisclaimerBar() {
  return (
    <div className="disclaimer-bar">
      <Info size={16} aria-hidden="true" />
      <DisclaimerText />
    </div>
  );
}
