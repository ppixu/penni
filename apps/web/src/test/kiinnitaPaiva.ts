import { afterEach, beforeEach, vi } from 'vitest';

/**
 * Kiinnittää "tämän päivän" tiedoston (tai describe-lohkon) testeille, jotta tulos ei riipu
 * ajopäivästä: testikirjoilla on vain tilikausi 2026. Vain `Date` väärennetään — ajastimet ja
 * lupaukset toimivat oikeasti — ja oikea kello palautetaan joka testin jälkeen.
 */
export function kiinnitaPaiva(pvm: string): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${pvm}T12:00:00`) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
