import type { PresetId } from "../camera/presets";
import type { AppConfig } from "../config";
import { CameraPresets } from "./CameraPresets";
import { CrowdLabels } from "./CrowdLabels";
import { DisclaimerBar } from "./DisclaimerBar";
import { Header } from "./Header";

export function Hud({
  config,
  preset,
  onPreset,
}: {
  config: AppConfig;
  preset: PresetId;
  onPreset(p: PresetId): void;
}) {
  return (
    <>
      <Header config={config} />
      <div className="hud">
        <div className="hud-bottom-left">
          <CrowdLabels />
          <CameraPresets preset={preset} onPreset={onPreset} />
        </div>
      </div>
      <DisclaimerBar measure />
    </>
  );
}
