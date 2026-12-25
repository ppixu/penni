import { afterEach, describe, expect, it, vi } from 'vitest';
import { kiinnitaTanaan, kuluvaVuosi, paikallinenTanaan } from './tanaan.js';

afterEach(() => {
  kiinnitaTanaan(null);
  vi.useRealTimers();
});

describe('paikallinenTanaan', () => {
  it('on oikea paikallinen päivä, ei UTC-päivä', () => {
    // Heti keskiyön jälkeen paikallista aikaa: Suomessa UTC-päivä on vielä edellinen.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 0, 30) });
    expect(paikallinenTanaan()).toBe('2027-01-01');
    expect(kuluvaVuosi()).toBe(2027);
  });

  it('kiinnitetty päivä voittaa kellon, ja null palauttaa oikean päivän', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 12) });
    kiinnitaTanaan('2026-10-31');
    expect(paikallinenTanaan()).toBe('2026-10-31');
    expect(kuluvaVuosi()).toBe(2026);
    // Globaaliin kelloon ei kosketa: aikaleimat ovat oikeita.
    expect(new Date().getFullYear()).toBe(2027);
    kiinnitaTanaan(null);
    expect(paikallinenTanaan()).toBe('2027-01-01');
  });
});
