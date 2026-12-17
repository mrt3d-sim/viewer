import type { CameraCommand } from '../camera/nudge';
import type { PresetId } from '../camera/presets';
import type { AppConfig } from '../config';
import { StationPanel } from '../panel/StationPanel';
import type { SelectionTarget } from '../selection/selection';
import { CameraToolbar } from './CameraToolbar';
import { CrowdLabels } from './CrowdLabels';
import { DisclaimerBar } from './DisclaimerBar';
import { Header } from './Header';

export function Hud({
  config,
  current,
  preset,
  orbiting,
  command,
  onPreset,
  onFly,
}: {
  config: AppConfig;
  current: PresetId | null;
  preset: PresetId;
  orbiting: boolean;
  command(c: CameraCommand): void;
  onPreset(p: PresetId): void;
  onFly(target: SelectionTarget): void;
}) {
  // Capture mode (decision 75): only the disclaimer stays over the scene.
  if (config.capture) return <DisclaimerBar measure />;
  return (
    <>
      <Header config={config} />
      <div className="hud">
        <CameraToolbar current={current} preset={preset} orbiting={orbiting} command={command} onPreset={onPreset} />
        <div className="hud-bottom-left">
          <CrowdLabels />
        </div>
        <StationPanel onFly={onFly} />
      </div>
      <DisclaimerBar measure />
    </>
  );
}
