import { describe, expect, it } from 'vitest';
import { poimiTiliotteet } from './poimiTiliotteet.js';
import { TiliotetiedostoVirhe } from './tiedosto/yhteiset.js';

describe('poimiTiliotteet', () => {
  it('liian suuri summa on tavallinen tiliotteen lukuvirhe', () => {
    const lue = () => poimiTiliotteet('22.6.2026   Testi Oy   99 999 999 999 999 993,00');
    expect(lue).toThrow(TiliotetiedostoVirhe);
    expect(lue).toThrow('Tiliotteen summaa ei voi lukea');
  });
});
