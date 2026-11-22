import type { Alert, FacilityId } from '../contracts/types';
import { resolveMsg, type Msg, type Translate } from '../i18n/message';
import { facilityNameMsg } from '../selection/facilities';

/** Alert as a catalog message, params as ../dashboard/src/panels/AlertFeed.tsx renders them (SIM-19). */
export function alertMessage(a: Alert): Msg {
  const p = a.params;
  switch (a.key) {
    case 'alert.facility_out_of_service':
      return { key: a.key, params: { facility: facilityNameMsg((p['facility_id'] ?? '') as FacilityId) } };
    case 'alert.platform_crowded':
      return { key: a.key, params: { track: p['track'] ?? '' } };
    case 'alert.train_delayed':
      return { key: a.key, params: { train_id: p['train_id'] ?? '', delay_minutes: p['delay_minutes'] ?? '' } };
  }
}

export function alertText(t: Translate, a: Alert): string {
  return resolveMsg(t, alertMessage(a));
}
