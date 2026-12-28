import { describe, expect, it } from 'vitest';
import { type Tili, lataaTili } from '../accounts/tili.js';
import { TositeTyyppi } from './enums.js';
import { odottaaKuittia } from './odottaaKuittia.js';

const TILIT = new Map<number, Tili>(
  [
    { numero: 1140, tyyppi: 'A', nimi: { fi: 'Koneet ja kalusto' } },
    { numero: 1930, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
    { numero: 2920, tyyppi: 'BV', nimi: { fi: 'Verovelka' } },
    { numero: 7300, tyyppi: 'D', nimi: { fi: 'Ohjelmistot ja pilvipalvelut' } },
    { numero: 8030, tyyppi: 'D', nimi: { fi: 'Pankin palvelumaksut' } },
  ].map((t) => [t.numero, lataaTili(t)]),
);

function meno(tili: number | null, tyyppi: number = TositeTyyppi.MENO) {
  return {
    tyyppi,
    viennit: [
      ...(tili === null ? [] : [{ tili, debet: 1000, kredit: 0 }]),
      { tili: 1930, debet: 0, kredit: 1000 },
    ] as never,
  };
}

describe('odottaaKuittia', () => {
  it('oston menotositteelta odotetaan kuittia', () => {
    expect(odottaaKuittia(meno(7300), TILIT)).toBe(true);
    expect(odottaaKuittia(meno(1140), TILIT)).toBe(true);
  });
  it('tiliöimätön menoluonnos odottaa kuittia', () => {
    expect(odottaaKuittia(meno(null), TILIT)).toBe(true);
  });
  it('pankin palvelumaksun tosite on tiliote', () => {
    expect(odottaaKuittia(meno(8030), TILIT)).toBe(false);
  });
  it('velan tai veron maksu ei odota kuittia', () => {
    expect(odottaaKuittia(meno(2920), TILIT)).toBe(false);
  });
  it('myynti, palkka ja siirto eivät odota kuittia', () => {
    for (const t of [TositeTyyppi.MYYNTILASKU, TositeTyyppi.PALKKA, TositeTyyppi.SIIRTO])
      expect(odottaaKuittia(meno(7300, t), TILIT)).toBe(false);
  });
});
