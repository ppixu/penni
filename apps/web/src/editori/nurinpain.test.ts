import { TositeTyyppi, lataaKartta } from '@penni/engine';
import { Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { johdaViennit } from './johdaViennit.js';
import { nurinpain } from './nurinpain.js';
import { uusiRivi } from './reducer.js';

/** Tilinumerot ovat tahallaan epätavallisia: sääntö lukee tilin luonteen, ei numeroväliä. */
const KARTTA = lataaKartta([
  { numero: 10, tyyppi: 'ARP', nimi: { fi: 'Pankki' } },
  { numero: 11, tyyppi: 'ARP', nimi: { fi: 'Säästötili' } },
  { numero: 20, tyyppi: 'D', nimi: { fi: 'Kulut' } },
  { numero: 21, tyyppi: 'DP', nimi: { fi: 'Muut kulut' } },
  { numero: 30, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
  { numero: 40, tyyppi: 'BO', nimi: { fi: 'Ostovelat' } },
  { numero: 50, tyyppi: 'AL', nimi: { fi: 'Alv-saatava' } },
  { numero: 51, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
]);

type Rivi = [tili: number, debet: number, kredit: number, alvKoodi?: number];

function tulos(tyyppi: number, ...rivit: Rivi[]) {
  const viennit = johdaViennit(
    rivit.map(([tili, debet, kredit, alvKoodi = 0]) =>
      uusiRivi({
        tili,
        debetSnt: Euro.fromCents(debet),
        kreditSnt: Euro.fromCents(kredit),
        alvKoodi,
        alvProsentti: alvKoodi === 0 ? 0 : 25.5,
        bruttoSyotto: alvKoodi !== 24,
      }),
    ),
    KARTTA,
    '2026-06-01',
  );
  return nurinpain(viennit, KARTTA, tyyppi).map((n) => [n.tili.numero, n.puoli]);
}
const { MENO, TULO, SIIRTO, MUISTIO } = TositeTyyppi;

describe('nurinpain', () => {
  it('oikein päin oleva meno ja tulo eivät laukaise', () => {
    expect(tulos(MENO, [20, 1000, 0], [10, 0, 1000])).toEqual([]);
    expect(tulos(TULO, [30, 0, 1000], [10, 1000, 0])).toEqual([]);
  });

  it('meno: kulutili kreditissä ja pankki debetissä', () => {
    expect(tulos(MENO, [20, 0, 1000], [10, 1000, 0])).toEqual([
      [20, 'kredit'],
      [10, 'debet'],
    ]);
  });

  it('meno: jo toinen riittää, kun mikään ei ole oikein päin', () => {
    expect(tulos(MENO, [21, 0, 1000], [40, 1000, 0])).toEqual([[21, 'kredit']]);
    expect(tulos(MENO, [40, 0, 1000], [10, 1000, 0])).toEqual([[10, 'debet']]);
  });

  it('tulo: tulotili debetissä tai pankki kreditissä', () => {
    expect(tulos(TULO, [30, 1000, 0], [10, 0, 1000])).toEqual([
      [30, 'debet'],
      [10, 'kredit'],
    ]);
    expect(tulos(TULO, [40, 1000, 0], [10, 0, 1000])).toEqual([[10, 'kredit']]);
  });

  it('korjausrivi ei laukaise samalla eikä toisella kulutilillä', () => {
    expect(tulos(MENO, [20, 1000, 0], [20, 0, 200], [10, 0, 800])).toEqual([]);
    expect(tulos(MENO, [20, 1000, 0], [21, 0, 200], [10, 0, 800])).toEqual([]);
    // Sama tosite nurinpäin: korjausrivi ei myöskään peitä sitä.
    expect(tulos(MENO, [20, 0, 1000], [21, 200, 0], [10, 800, 0])).toEqual([
      [20, 'kredit'],
      [10, 'debet'],
    ]);
  });

  it('siirto omien tilien tai kulutilien välillä ei laukaise', () => {
    expect(tulos(MENO, [11, 1000, 0], [10, 0, 1000])).toEqual([]);
    expect(tulos(MENO, [20, 0, 1000], [21, 1000, 0])).toEqual([]);
  });

  it('alv-viennit ja alv-tilit eivät laukaise', () => {
    // Tavallinen verollinen osto, käänteinen alv ja alv-velan maksu.
    expect(tulos(MENO, [20, 1255, 0, 21], [10, 0, 1255])).toEqual([]);
    expect(tulos(MENO, [20, 1000, 0, 24], [10, 0, 1000])).toEqual([]);
    expect(tulos(MENO, [51, 1000, 0], [10, 0, 1000])).toEqual([]);
    expect(tulos(MENO, [50, 0, 1000], [51, 1000, 0])).toEqual([]);
    expect(tulos(TULO, [51, 1000, 0], [50, 0, 1000])).toEqual([]);
    // Vain perusvienti nimetään nurinpäin olevasta verollisesta ostosta.
    expect(tulos(MENO, [20, 0, 1255, 21], [40, 1255, 0])).toEqual([[20, 'kredit']]);
  });

  it('muut tositetyypit eivät laukaise', () => {
    for (const tyyppi of [SIIRTO, MUISTIO])
      expect(tulos(tyyppi, [20, 0, 1000], [10, 1000, 0])).toEqual([]);
  });
});
