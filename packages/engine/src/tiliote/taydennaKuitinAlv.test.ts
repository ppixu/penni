import { type Cents, Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { type Tili, lataaKartta } from '../accounts/tili.js';
import { AlvKoodi } from '../alv/koodit.js';
import type { Kuitti } from '../kuitti/kuitti.js';
import type { TositeVienti } from '../vouchers/types.js';
import { taydennaKuitinAlv } from './taydennaKuitinAlv.js';

const CHART: Tili[] = lataaKartta([
  { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
  { numero: 2939, tyyppi: 'BL', nimi: { fi: 'ALV-velka' } },
  { numero: 1763, tyyppi: 'AL', nimi: { fi: 'ALV-saatava' } },
  { numero: 7200, tyyppi: 'D', nimi: { fi: 'Matkat' } },
  { numero: 7530, tyyppi: 'DH', nimi: { fi: 'Edustuskulut' } },
]);
const snt = (n: number): Cents => Euro.fromCents(n);

const vienti = (tili: number, debet: number, kredit: number, muut = {}): TositeVienti => ({
  tili,
  debet: snt(debet),
  kredit: snt(kredit),
  pvm: '2026-10-27',
  alvKoodi: 0,
  alvProsentti: 0,
  ...muut,
});
const PANKKI = vienti(1910, 0, 4690, { selite: 'JUNAMATKAT', arkistotunnus: 'A1' });
const osto = (muut = {}, tili = 7200) => [vienti(tili, 4690, 0, muut), PANKKI];
const kuitti = (muut: Partial<Kuitti> = {}): Kuitti => ({
  valuutta: 'EUR',
  bruttoSumma: snt(4690),
  alv: [{ kanta: 13.5, netto: snt(4132), vero: snt(558), brutto: snt(4690) }],
  ...muut,
});
const saldo = (v: readonly TositeVienti[]) => v.reduce((s, x) => s + x.debet - x.kredit, 0);

describe('taydennaKuitinAlv', () => {
  it('jakaa oston nettoon ja alv:hen; pankki, kohdennus ja selite säilyvät', () => {
    const uudet = taydennaKuitinAlv(osto({ kohdennus: 3, selite: 'Tampere' }), kuitti(), CHART);
    expect(uudet).toHaveLength(3);
    expect(uudet?.[0]).toMatchObject({
      tili: 7200,
      debet: 4132,
      alvKoodi: AlvKoodi.OSTOT_NETTO,
      alvProsentti: 13.5,
      kohdennus: 3,
      selite: 'Tampere',
    });
    expect(uudet?.[1]).toMatchObject({ tili: 1763, debet: 558, kohdennus: 3, selite: 'Tampere' });
    expect(uudet?.[2]).toBe(PANKKI);
    expect(saldo(uudet ?? [])).toBe(0);
  });

  it('usean kannan kuitti jakautuu kannoittain sentilleen', () => {
    const uudet = taydennaKuitinAlv(
      osto(),
      kuitti({
        alv: [
          { kanta: 25.5, brutto: snt(1999) },
          { kanta: 13.5, brutto: snt(2691) },
        ],
      }),
      CHART,
    );
    expect(uudet).toHaveLength(5);
    expect(saldo(uudet ?? [])).toBe(0);
  });

  it('dollarikuitin alennusprosentti ei ole alv', () => {
    const dollarit = kuitti({
      valuutta: 'USD',
      bruttoSumma: snt(5200),
      veloitettuEur: snt(4690),
      alv: [{ kanta: 10, brutto: snt(5200) }],
    });
    expect(taydennaKuitinAlv(osto(), dollarit, CHART)).toBeNull();
  });

  it('käännetty alv kirjataan molemmille puolille', () => {
    const uudet = taydennaKuitinAlv(
      osto(),
      kuitti({ alv: [], kaanteinenAlv: true, alue: 'EU' }),
      CHART,
    );
    expect(uudet?.map((v) => v.tili)).toEqual([7200, 1763, 2939, 1910]);
    expect(uudet?.[0]).toMatchObject({ debet: 4690, alvProsentti: 25.5 });
    expect(saldo(uudet ?? [])).toBe(0);
  });

  it.each<[string, TositeVienti[], Kuitti]>([
    ['edustus', osto({}, 7530), kuitti()],
    ['alv jo valittu', osto({ alvKoodi: 21, alvProsentti: 25.5 }), kuitti()],
    ['eri summa', osto(), kuitti({ bruttoSumma: snt(4680) })],
    ['vajaa erittely', osto(), kuitti({ alv: [{ kanta: 25.5, brutto: snt(1000) }] })],
    ['ei alv:tä kuitilla', osto(), kuitti({ alv: [] })],
    ['nollakanta', osto(), kuitti({ alv: [{ kanta: 0, brutto: snt(4690) }] })],
    ['tili puuttuu', [PANKKI], kuitti()],
    ['monta riviä', [vienti(7200, 4000, 0), vienti(7530, 690, 0), PANKKI], kuitti()],
  ])('ei muuta vientejä: %s', (_nimi, viennit, k) => {
    expect(taydennaKuitinAlv(viennit, k, CHART)).toBeNull();
  });
});
