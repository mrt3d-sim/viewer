import { createContext } from 'react';
import type { FacilityId, Track } from '../contracts/types';

export type SelectionTarget =
  | { kind: 'train'; id: string }
  | { kind: 'platform'; track: Track }
  | { kind: 'facility'; id: FacilityId };

export interface SelectionHandlers {
  onSelect(t: SelectionTarget): void;
  onHover(t: SelectionTarget | null): void;
}

export const SelectionContext = createContext<SelectionHandlers>({
  onSelect: () => {},
  onHover: () => {},
});

export function targetKey(t: SelectionTarget): string {
  switch (t.kind) {
    case 'train':
      return `train:${t.id}`;
    case 'platform':
      return `platform:${t.track}`;
    case 'facility':
      return `facility:${t.id}`;
  }
}
