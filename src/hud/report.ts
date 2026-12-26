import type { CameraPose } from '../camera/presets';
import { appUrl, type AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import type { Lang } from '../i18n/I18nProvider';
import type { Floor } from '../scene/floors';
import { unixTime } from '../state/simTime';

/** What is on screen; null is not known, and left out. */
export interface ReportedView {
  floor: Floor;
  pose: CameraPose | null;
  snapshot: Pick<Snapshot, 'sim_time' | 'emitted_at'> | null;
}

/** The feedback form of `web` for something that looks wrong here (VIEW-23): `FeedbackView` in ../platform/contracts/cms/openapi.yaml. */
export function reportUrl({ webUrl, version }: Pick<AppConfig, 'webUrl' | 'version'>, theme: 'light' | 'dark' | 'system', lang: Lang, { floor, pose, snapshot }: ReportedView): string {
  return appUrl(webUrl + (lang === 'id' ? '/masukan/' : '/en/feedback/'), theme, lang, {
    kind: 'looks_wrong',
    app: 'viewer',
    // Without a scene no floor is on screen.
    floor: pose && floor,
    // Number drops the zeros at the end, and String writes −0 as 0.
    camera: pose && [...pose.eye, ...pose.target].map((v) => String(Number(v.toFixed(2)))).join(),
    sim_time: snapshot && String(unixTime(snapshot)),
    version,
  });
}
