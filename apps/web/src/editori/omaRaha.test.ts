import { oletusTilit } from '@penni/charts';
import { lataaKartta } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { osuuArkisanaan } from './arkisanat.js';
import { omanRahanTili } from './omaRaha.js';

const chart = lataaKartta(oletusTilit);
const nimella = (numero: number) => chart.find((t) => t.numero === numero)?.nimi.fi ?? '';

describe('omanRahanTili', () => {
  it('toiminimessä yksityissijoitus, yhtiössä velka osakkaalle', () => {
    expect(omanRahanTili(chart, 'tmi')).toBe(2132);
    expect(omanRahanTili(chart, 'oy')).toBe(2894);
    expect(omanRahanTili(chart, 'ay')).toBe(2894);
  });

  it('ei tarjoa muuta tiliä, jolla sattuu olemaan sama numero', () => {
    const muu = chart.map((t) => (t.numero === 2894 ? { ...t, nimi: { fi: 'Muut velat' } } : t));
    expect(omanRahanTili(muu, 'oy')).toBeUndefined();
    expect(omanRahanTili([], 'tmi')).toBeUndefined();
  });

  it('samat tilit löytyvät arkisanoilla', () => {
    for (const haku of ['oma raha', 'omat rahat', 'itse'])
      for (const numero of [2132, 2894]) expect(osuuArkisanaan(nimella(numero), haku)).toBe(true);
    expect(osuuArkisanaan(nimella(2894), 'oma auto')).toBe(false);
  });
});
