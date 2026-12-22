import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type Lang } from '../i18n/I18nProvider';
import { setFloor, type Floor } from '../scene/floors';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { FloorSwitch } from './FloorSwitch';

function mount(lang: Lang = 'id', out: string[] = []) {
  const store = createStationStore();
  const snapshot = makeSnapshot(100);
  store.receive({ ...snapshot, facilities: out.map((id) => ({ id, status: 'out_of_service' })) } as unknown as typeof snapshot);
  const onFloor = vi.fn((floor: Floor) => setFloor(floor));
  render(
    <I18nProvider initialLang={lang}>
      <StoreProvider store={store}>
        <FloorSwitch onFloor={onFloor} />
      </StoreProvider>
    </I18nProvider>,
  );
  return onFloor;
}

const radio = (name: string | RegExp) => screen.getByRole('radio', { name });

beforeEach(() => setFloor('all'));

describe('FloorSwitch', () => {
  it.each([
    ['id', 'Lantai', ['Jalan', 'Concourse', 'Peron', 'Semua'], 'Lantai: Peron'],
    ['en', 'Floor', ['Street', 'Concourse', 'Platform', 'All'], 'Floor: Platform'],
  ] as const)('%s: a group of floors from the top down that says which is in view', (lang, group, names, said) => {
    mount(lang);
    expect(screen.getByRole('radiogroup', { name: group })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((el) => el.textContent)).toEqual(names);
    expect(radio(names[3])).toBeChecked();
    act(() => setFloor('platform'));
    expect(radio(names[2])).toBeChecked();
    expect(radio(names[3])).not.toBeChecked();
    expect(screen.getByRole('status').textContent).toBe(said);
  });

  it('is one tab stop; arrows go round the floors and choose', () => {
    const onFloor = mount();
    expect(screen.getAllByRole('radio').map((el) => el.tabIndex)).toEqual([-1, -1, -1, 0]);
    radio('Semua').focus();
    fireEvent.keyDown(radio('Semua'), { key: 'ArrowDown' });
    expect(radio('Jalan')).toHaveFocus();
    fireEvent.keyDown(radio('Jalan'), { key: 'ArrowDown' });
    fireEvent.keyDown(radio('Concourse'), { key: 'ArrowUp' });
    expect(onFloor.mock.calls.map(([f]) => f)).toEqual(['street', 'concourse', 'street']);
  });

  it('Page Up and Page Down go one floor up and down and stop at the ends; a click goes back to the floor in view', () => {
    const onFloor = mount();
    const press = (key: string) => fireEvent.keyDown(document.body, { key });
    ['PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageDown'].forEach(press);
    expect(onFloor.mock.calls.map(([f]) => f)).toEqual(['platform', 'concourse', 'street', 'concourse']);
    fireEvent.click(radio('Concourse'));
    expect(onFloor).toHaveBeenLastCalledWith('concourse');
  });

  it('names the other floors with something out of service', () => {
    mount('id', ['ESC-P2', 'LFT-3']);
    expect(radio('Peron, ada gangguan')).toBeInTheDocument();
    expect(radio('Concourse, ada gangguan')).toBeInTheDocument();
    expect(radio('Jalan')).toBeInTheDocument();
    act(() => setFloor('platform'));
    expect(radio('Peron')).toBeChecked();
  });
});
