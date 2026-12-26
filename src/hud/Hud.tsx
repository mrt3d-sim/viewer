import type { CameraCommand } from '../camera/nudge';
import type { CameraPose, PresetId } from '../camera/presets';
import type { AppConfig } from '../config';
import { StationPanel } from '../panel/StationPanel';
import type { Floor } from '../scene/floors';
import type { SelectionTarget } from '../selection/selection';
import { Tour, type TourStep } from '../tour/Tour';
import { CameraToolbar } from './CameraToolbar';
import { DisclaimerBar } from './DisclaimerBar';
import { FloorSwitch } from './FloorSwitch';
import { Header } from './Header';
import { ModePopoverProvider, type Worlds } from './ModePopover';
import { ReplayBar } from './ReplayBar';
import { OccupancyStrip } from '../strip/OccupancyStrip';
import { PHONE_QUERY, useMedia } from './useMedia';

export function Hud({
  config,
  current,
  orbiting,
  command,
  pose,
  onPreset,
  onFloor,
  onCinema,
  onFly,
  onDock,
  onRetry,
  worlds,
  tour,
}: {
  config: AppConfig;
  current: PresetId | null;
  orbiting: boolean;
  command(c: CameraCommand): void;
  /** Where the camera is; null without a scene. */
  pose(): CameraPose | null;
  onPreset(p: PresetId): void;
  /** None after the scene has failed or before it is ready: under the loading screen its camera goes through every floor. */
  onFloor?: ((floor: Floor) => void) | undefined;
  /** Plays the shot at the roundabout and says whether it came; none until it can. `linked`: the page opens with it. */
  onCinema?: ((linked: boolean) => Promise<boolean>) | undefined;
  onFly(target: SelectionTarget): void;
  onDock?: (x: number, y: number) => void;
  onRetry?: () => void;
  worlds: Worlds;
  tour: { open: boolean; start(): void; close(): void; onStep(step: TourStep): void };
}) {
  /** Below 600 px the strip is a compact row inside the bottom sheet. */
  const phone = useMedia(PHONE_QUERY);
  // Capture mode (decision 75): only the disclaimer stays over the scene.
  if (config.capture) return <DisclaimerBar measure />;
  return (
    <ModePopoverProvider worlds={worlds}>
      <Header config={config} onFly={onFly} onRetry={onRetry} />
      <div className="hud">
        <ReplayBar config={config} />
        {tour.open ? <Tour onStep={tour.onStep} onClose={tour.close} onPeak={config.mockMode ? undefined : () => worlds.see('peak')} /> : null}
        {onFloor ? <FloorSwitch onFloor={onFloor} /> : null}
        <CameraToolbar config={config} current={current} orbiting={orbiting} command={command} pose={pose} onPreset={onPreset} onCinema={onCinema} onTour={tour.start} />
        {phone ? null : <OccupancyStrip />}
        <StationPanel config={config} onFly={onFly} onRetry={onRetry} {...(onDock ? { onDock } : {})} />
      </div>
      <DisclaimerBar measure />
    </ModePopoverProvider>
  );
}
