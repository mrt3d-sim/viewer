import type { CameraPose } from '../camera/presets';
import { appUrl, type AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import type { Lang } from '../i18n/I18nProvider';
import type { Floor } from '../scene/floors';
import { near } from '../state/simTime';

const WIB_S = 7 * 3600;

/** What is on screen; null is not known, and left out. */
export interface ReportedView {
  floor: Floor;
  pose: CameraPose | null;
  snapshot: Pick<Snapshot, 'sim_time' | 'emitted_at'> | null;
}

/** The clock of the HUD in Unix seconds. It has no date: the day is the one nearest to when the message was made. */
function unixTime({ sim_time, emitted_at }: Pick<Snapshot, 'sim_time' | 'emitted_at'>): number {
  return near(sim_time, Date.parse(emitted_at) / 1000 + WIB_S) - WIB_S;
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
