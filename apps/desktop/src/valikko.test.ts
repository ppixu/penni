import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ Menu: {} }));

const { valikkopohja } = await import('./valikko.js');

const toiminnot = {
  uusiKirja: () => {},
  avaaKirja: () => {},
  avaaViimeisin: () => {},
  tuoKitsas: () => {},
  varmuuskopioi: () => {},
  naytaVarmuuskopiot: () => {},
  viimeisimmat: () => [],
};

/** Kaikki valikon rivit alavalikoineen. */
function rivit(pohja: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return pohja.flatMap((r) => [r, ...(Array.isArray(r.submenu) ? rivit(r.submenu) : [])]);
}

describe.each(['darwin', 'win32', 'linux'] as const)('valikkopohja (%s)', (alusta) => {
  const pohja = valikkopohja(toiminnot, alusta);

  // Rooli ilman omaa nimeä saa Electronilta englanninkielisen tekstin.
  it('jokaisella rivillä on oma suomenkielinen nimi', () => {
    const nimettomat = rivit(pohja).filter((r) => r.type !== 'separator' && !r.label);
    expect(nimettomat).toEqual([]);
  });

  it('muokkauksen perustoiminnot ovat mukana', () => {
    const roolit = rivit(pohja).map((r) => r.role);
    for (const rooli of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'quit'])
      expect(roolit).toContain(rooli);
  });
});

describe('valikkopohja', () => {
  it('sovellusvalikko on vain macOS:llä', () => {
    const nimet = (alusta: NodeJS.Platform) => valikkopohja(toiminnot, alusta).map((r) => r.label);
    expect(nimet('darwin')).toEqual(['Penni', 'Tiedosto', 'Muokkaa', 'Näytä', 'Ikkuna']);
    expect(nimet('win32')).toEqual(['Tiedosto', 'Muokkaa', 'Näytä', 'Ikkuna']);
  });
});
