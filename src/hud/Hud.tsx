import type { CameraCommand } from '../camera/nudge';
import type { PresetId } from '../camera/presets';
import type { AppConfig } from '../config';
import { StationPanel } from '../panel/StationPanel';
import type { SelectionTarget } from '../selection/selection';
import { CameraToolbar } from './CameraToolbar';
import { DisclaimerBar } from './DisclaimerBar';
import { Header } from './Header';
import { OccupancyStrip } from '../strip/OccupancyStrip';
import { useMedia } from './useMedia';

/** DESIGN Layout: the mobile tier. */
export const PHONE_QUERY = '(width < 600px)';

export function Hud({
  config,
  current,
  orbiting,
  command,
  onPreset,
  onFly,
  onDock,
  onRetry,
}: {
  config: AppConfig;
  current: PresetId | null;
  orbiting: boolean;
  command(c: CameraCommand): void;
  onPreset(p: PresetId): void;
  onFly(target: SelectionTarget): void;
  onDock?: (px: number) => void;
  onRetry?: () => void;
}) {
  /** Below 600 px the strip is a compact row inside the bottom sheet. */
  const phone = useMedia(PHONE_QUERY);
  // Capture mode (decision 75): only the disclaimer stays over the scene.
  if (config.capture) return <DisclaimerBar measure />;
  return (
    <>
      <Header config={config} onFly={onFly} onRetry={onRetry} />
      <div className="hud">
        <CameraToolbar current={current} orbiting={orbiting} command={command} onPreset={onPreset} />
        {phone ? null : <OccupancyStrip />}
        <StationPanel onFly={onFly} onRetry={onRetry} {...(onDock ? { onDock } : {})} />
      </div>
      <DisclaimerBar measure />
    </>
  );
}
