import { useRef } from "react";
import type { PresetId } from "../camera/presets";
import type { AppConfig } from "../config";
import { CameraPresets } from "./CameraPresets";
import { CrowdLabels } from "./CrowdLabels";
import { DisclaimerChip } from "./DisclaimerChip";
import { useHeightVar } from "./heightVar";
import { MockBanner } from "./MockBanner";
import { SignBand } from "./SignBand";

export function Hud({
  config,
  preset,
  onPreset,
}: {
  config: AppConfig;
  preset: PresetId;
  onPreset(p: PresetId): void;
}) {
  const top = useRef<HTMLElement>(null);
  useHeightVar(top, "--hud-top-h");
  return (
    <>
      <div className="hud">
        <header className="hud-top" ref={top}>
          <SignBand config={config} />
          <div className="queue-rule" />
          {config.mockMode ? <MockBanner config={config} /> : null}
        </header>
        <div className="hud-bottom-left">
          <CrowdLabels />
          <CameraPresets preset={preset} onPreset={onPreset} />
        </div>
      </div>
      <DisclaimerChip />
    </>
  );
}
