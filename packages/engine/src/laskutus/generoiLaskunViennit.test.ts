import { type Cents, Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { AlvKoodi, alvKoodilla } from '../alv/koodit.js';
import { Maksutapa, VientiTyyppi } from '../vouchers/enums.js';
import type { TositeRivi } from '../vouchers/types.js';
import { generoiLaskunViennit } from './generoiLaskunViennit.js';

const TILIT = {
  saatava: 1701,
  kateinen: 1910,
  kortti: 1911,
  oletusMyynti: 3000,
  alvVelka: 2939,
  kohdentamatonAlvVelka: 2949,
  ennakkosaatavat: 1715,
  ennakkotili: 2861,
  ennakkoAlv: 29392,
};
const netto = (
  aNetto: number,
  alvProsentti = 25.5,
  alvKoodi: number = AlvKoodi.MYYNNIT_NETTO,
): TositeRivi => ({
  myyntiKpl: 1,
  aNetto,
  alvKoodi,
  alvProsentti,
});
const summa = (viennit: { debet: Cents; kredit: Cents }[], f: 'debet' | 'kredit') =>
  viennit.reduce((a, v) => a + v[f], 0);

describe('generoiLaskunViennit', () => {
  it('LASKU: does not assign an erä (the resource layer owns erä assignment)', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(100)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    const ar = v.find((x) => x.tili === 1701);
    const tulo = v.find((x) => x.tili === 3000);
    const alv = v.find((x) => x.tili === 2939);
    expect(ar?.debet).toBe(12550);
    expect(ar?.era).toBeUndefined();
    expect(ar?.tyyppi).toBe(VientiTyyppi.MYYNTI + VientiTyyppi.VASTAKIRJAUS);
    expect(tulo?.kredit).toBe(10000);
    expect(tulo?.tyyppi).toBe(VientiTyyppi.MYYNTI + VientiTyyppi.KIRJAUS);
    expect(alv?.kredit).toBe(2550);
    expect(alv?.alvKoodi).toBe(alvKoodilla(AlvKoodi.MYYNNIT_NETTO, AlvKoodi.ALVKIRJAUS));
    expect(alv?.tyyppi).toBe(VientiTyyppi.MYYNTI + VientiTyyppi.ALVKIRJAUS);
    expect(summa(v, 'debet')).toBe(summa(v, 'kredit'));
    expect(v[0]?.tili).toBe(1701); // receivable leg emitted first
  });

  it('aggregates same account+code+rate rows into one revenue leg', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(100), netto(50)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    const tulot = v.filter((x) => x.tili === 3000);
    expect(tulot).toHaveLength(1);
    expect(tulot[0]?.kredit).toBe(15000);
  });

  it('splits distinct rates into separate VAT legs', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(100, 25.5), netto(100, 14)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    const alvit = v.filter((x) => x.tili === 2939);
    expect(alvit).toHaveLength(2);
    expect(alvit.map((x) => x.kredit).sort((a, b) => a - b)).toEqual([1400, 2550]);
    expect(summa(v, 'debet')).toBe(summa(v, 'kredit'));
  });

  it('splits explicit per-row tili into separate revenue legs', () => {
    const rivit: TositeRivi[] = [
      { ...netto(100), tili: 3000 },
      { ...netto(100), tili: 3001 },
    ];
    const v = generoiLaskunViennit({
      rivit,
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(v.find((x) => x.tili === 3000)?.kredit).toBe(10000);
    expect(v.find((x) => x.tili === 3001)?.kredit).toBe(10000);
  });

  it('emits NO VAT leg for a zero-rated code (gross = net)', () => {
    const v = generoiLaskunViennit({
      rivit: [
        { myyntiKpl: 1, aNetto: 100, alvKoodi: AlvKoodi.RAKENNUSPALVELU_MYYNTI, alvProsentti: 0 },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(v.some((x) => x.tili === 2939)).toBe(false);
    expect(v.find((x) => x.tili === 1701)?.debet).toBe(10000);
  });

  it('KATEINEN debits the cash account with no era; KORTTIMAKSU the card account', () => {
    const kate = generoiLaskunViennit({
      rivit: [netto(100)],
      maksutapa: Maksutapa.KATEINEN,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(kate.find((x) => x.debet > 0)?.tili).toBe(1910);
    expect(kate.find((x) => x.debet > 0)?.era).toBeUndefined();
    const kortti = generoiLaskunViennit({
      rivit: [netto(100)],
      maksutapa: Maksutapa.KORTTIMAKSU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(kortti.find((x) => x.debet > 0)?.tili).toBe(1911);
  });

  it('keeps the ledger balanced on a rounding-edge invoice (3 × 3.33 € net)', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(3.33), netto(3.33), netto(3.33)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(summa(v, 'debet')).toBe(summa(v, 'kredit'));
  });
});

describe('generoiLaskunViennit maksuperusteinen', () => {
  it('routes the VAT leg to the holding account with code 418 and revenue code 18', () => {
    const viennit = generoiLaskunViennit({
      rivit: [{ myyntiKpl: 1, aNetto: 100, alvKoodi: AlvKoodi.MYYNNIT_NETTO, alvProsentti: 25.5 }],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      maksuperusteinen: true,
      tilit: {
        saatava: 1701,
        kateinen: 1910,
        kortti: 1912,
        oletusMyynti: 3000,
        alvVelka: 2939,
        kohdentamatonAlvVelka: 2949,
        ennakkosaatavat: 1715,
        ennakkotili: 2861,
        ennakkoAlv: 29392,
      },
    });
    const revenue = viennit.find((v) => v.tili === 3000);
    expect(revenue?.alvKoodi).toBe(AlvKoodi.MAKSUPERUSTEINEN_MYYNTI); // 18
    const vat = viennit.find((v) => v.tili === 2949); // holding KOHDENTAMATONALVVELKA
    expect(vat?.kredit).toBe(Euro.fromCents(2_550));
    expect(vat?.alvKoodi).toBe(418);
    expect(vat?.era).toBeUndefined();
    expect(viennit.some((v) => v.tili === 2939)).toBe(false); // real ALVVELKA unused
    // still balanced
    expect(viennit.reduce((a, v) => a + v.debet, 0)).toBe(
      viennit.reduce((a, v) => a + v.kredit, 0),
    );
  });

  it('accrual (default) still posts VAT to the real ALVVELKA with code 111', () => {
    const viennit = generoiLaskunViennit({
      rivit: [{ myyntiKpl: 1, aNetto: 100, alvKoodi: AlvKoodi.MYYNNIT_NETTO, alvProsentti: 25.5 }],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: {
        saatava: 1701,
        kateinen: 1910,
        kortti: 1912,
        oletusMyynti: 3000,
        alvVelka: 2939,
        kohdentamatonAlvVelka: 2949,
        ennakkosaatavat: 1715,
        ennakkotili: 2861,
        ennakkoAlv: 29392,
      },
    });
    expect(viennit.find((v) => v.tili === 2939)?.alvKoodi).toBe(111);
    expect(viennit.some((v) => v.tili === 2949)).toBe(false);
  });
});

describe('generoiLaskunViennit marginaaliverotus', () => {
  it('margin sale (code 13) books the full revenue with no VAT leg', () => {
    const viennit = generoiLaskunViennit({
      rivit: [
        { myyntiKpl: 1, aNetto: 100, alvKoodi: AlvKoodi.MYYNNIT_MARGINAALI, alvProsentti: 25.5 },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: {
        saatava: 1701,
        kateinen: 1910,
        kortti: 1912,
        oletusMyynti: 3000,
        alvVelka: 2939,
        kohdentamatonAlvVelka: 2949,
        ennakkosaatavat: 1715,
        ennakkotili: 2861,
        ennakkoAlv: 29392,
      },
    });
    const revenue = viennit.find((v) => v.tili === 3000);
    expect(revenue?.kredit).toBe(Euro.fromCents(10_000));
    expect(revenue?.alvKoodi).toBe(13);
    // no VAT leg, AR == revenue (full margin amount)
    expect(viennit.filter((v) => v.debet > 0 || v.kredit > 0)).toHaveLength(2); // AR + revenue only
    expect(viennit.find((v) => v.debet > 0)?.debet).toBe(Euro.fromCents(10_000));
  });

  it('jakso kirjoittuu vain tulovienteihin', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(100)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-12-15',
      tilit: TILIT,
      jakso: { alkaa: '2026-12-15', loppuu: '2027-01-14' },
    });
    const tulo = v.find((x) => x.tili === 3000);
    expect(tulo?.jaksoalkaa).toBe('2026-12-15');
    expect(tulo?.jaksoloppuu).toBe('2027-01-14');
    for (const tili of [1701, 2939]) {
      const muu = v.find((x) => x.tili === tili);
      expect(muu).toBeDefined();
      expect(muu).not.toHaveProperty('jaksoalkaa');
      expect(muu).not.toHaveProperty('jaksoloppuu');
    }
  });

  it('ilman jaksoa vienneille ei tule jaksokenttiä', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(100)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-12-15',
      tilit: TILIT,
    });
    for (const x of v) expect(x).not.toHaveProperty('jaksoalkaa');
  });
});

describe('generoiLaskunViennit: merkkaukset', () => {
  it('kopioi merkkaukset tulovientiin', () => {
    const v = generoiLaskunViennit({
      rivit: [{ ...netto(100), kohdennus: 4, merkkaukset: [7, 3] }],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    const tulo = v.find((x) => x.tili === 3000);
    expect(tulo?.kohdennus).toBe(4);
    expect(tulo?.merkkaukset).toEqual([3, 7]);
    expect(v.find((x) => x.tili === 1701)?.merkkaukset).toBeUndefined();
  });

  it('pelkästään merkkauksiltaan eroavat rivit tuottavat kaksi tulovientiä', () => {
    const v = generoiLaskunViennit({
      rivit: [
        { ...netto(100), merkkaukset: [7] },
        { ...netto(50) },
        { ...netto(20), merkkaukset: [7] },
        { ...netto(10), merkkaukset: [] },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    const tulot = v.filter((x) => x.tili === 3000);
    expect(tulot).toHaveLength(2);
    expect(tulot.find((x) => x.merkkaukset !== undefined)).toMatchObject({
      kredit: 12000,
      merkkaukset: [7],
    });
    const ilman = tulot.find((x) => x.merkkaukset === undefined);
    expect(ilman?.kredit).toBe(6000);
    expect(ilman && 'merkkaukset' in ilman).toBe(false);
    expect(summa(v, 'debet')).toBe(summa(v, 'kredit'));
  });

  it('merkkausten järjestys ei erota ryhmiä', () => {
    const v = generoiLaskunViennit({
      rivit: [
        { ...netto(100), merkkaukset: [3, 7] },
        { ...netto(50), merkkaukset: [7, 3] },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(v.filter((x) => x.tili === 3000)).toHaveLength(1);
  });
});

describe('generoiLaskunViennit: ennakot', () => {
  it('käyttää ennakkotilejä myös maksuperusteisella ennakkolaskulla', () => {
    const pvm = '2026-06-01';
    const v = generoiLaskunViennit({
      rivit: [
        { ...netto(100), tili: 3001, ennakkoTosite: 42, kohdennus: 4, merkkaukset: [7] },
        { ...netto(50, 25.5, AlvKoodi.MYYNNIT_BRUTTO), kohdennus: 4, merkkaukset: [7] },
      ],
      maksutapa: Maksutapa.ENNAKKOLASKU,
      pvm,
      otsikko: 'Ennakkolasku',
      tilit: TILIT,
      maksuperusteinen: true,
      jakso: { alkaa: pvm, loppuu: '2026-06-30' },
    });
    expect(v.map((x) => [x.tili, x.debet, x.kredit, x.alvKoodi])).toEqual([
      [1715, 17550, 0, 0],
      [2861, 0, 10000, 51],
      [2861, 0, 5000, 12],
      [29392, 0, 2550, 451],
    ]);
    expect(v[1]).toMatchObject({ kohdennus: 4, merkkaukset: [7] });
    for (const x of v) {
      expect(x).toMatchObject({ pvm, selite: 'Ennakkolasku' });
      expect(x).not.toHaveProperty('era');
      expect(x).not.toHaveProperty('jaksoalkaa');
      expect(x).not.toHaveProperty('jaksoloppuu');
    }
  });

  it('kirjaa vähennykset tulovientien jälkeen ja pyöristää yhteisen ALV:n kerran', () => {
    const v = generoiLaskunViennit({
      rivit: [
        { ...netto(-0.03, 25), tili: 2862, ennakkoTosite: 0 },
        { ...netto(10.02, 25), tili: 2861 },
        { ...netto(-0.01, 25), ennakkoTosite: 41, kohdennus: 4, merkkaukset: [7] },
        { ...netto(-0.01, 25), ennakkoTosite: 42 },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
      maksuperusteinen: true,
      jakso: { alkaa: '2026-06-01', loppuu: '2026-06-30' },
    });
    expect(v.map((x) => [x.tili, x.debet, x.kredit, x.alvKoodi])).toEqual([
      [1701, 1246, 0, 0],
      [2861, 0, 1002, 18],
      [2862, 3, 0, 11],
      [2861, 2, 0, 11],
      [2949, 0, 249, 418],
    ]);
    expect(v[1]).toMatchObject({ jaksoalkaa: '2026-06-01', jaksoloppuu: '2026-06-30' });
    for (const x of v.slice(2, 4)) {
      expect(x).toMatchObject({
        alvProsentti: 25,
        tyyppi: VientiTyyppi.MYYNTI + VientiTyyppi.KIRJAUS,
      });
      expect(x).not.toHaveProperty('kohdennus');
      expect(x).not.toHaveProperty('merkkaukset');
      expect(x).not.toHaveProperty('jaksoalkaa');
      expect(x).not.toHaveProperty('jaksoloppuu');
    }
    expect(summa(v, 'debet')).toBe(summa(v, 'kredit'));
  });
});

describe('generoiLaskunViennit: ryhmittely ja pyöristys', () => {
  it('säilyttää tuloryhmän, jonka rivit kumoavat toisensa', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(1), netto(-1)],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(v.map((x) => [x.tili, x.debet, x.kredit])).toEqual([
      [1701, 0, 0],
      [3000, 0, 0],
    ]);
  });

  it('erottaa kohdennukset ja säilyttää tulo- ja ALV-ryhmien järjestyksen', () => {
    const merkkaukset = [7, 3, 7, -1];
    const v = generoiLaskunViennit({
      rivit: [
        { ...netto(1, 14), kohdennus: 4, merkkaukset },
        netto(2),
        { ...netto(4, 14), kohdennus: 0, merkkaukset: [3, 7] },
        { ...netto(8, 14), merkkaukset: [3, 7] },
      ],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      tilit: TILIT,
    });
    expect(v.map((x) => [x.tili, x.kredit, x.alvProsentti])).toEqual([
      [1701, 0, 0],
      [3000, 100, 14],
      [3000, 200, 25.5],
      [3000, 1200, 14],
      [2939, 182, 14],
      [2939, 51, 25.5],
    ]);
    expect(v[1]).toMatchObject({ kohdennus: 4, merkkaukset: [3, 7] });
    expect(v[3]).not.toHaveProperty('kohdennus');
    expect(v[3]?.merkkaukset).toEqual([3, 7]);
    expect(merkkaukset).toEqual([7, 3, 7, -1]);
  });

  it('säilyttää hyvityksen etumerkit ja ohittaa nollarivit sekä nollaan pyöristyvän ALV:n', () => {
    const v = generoiLaskunViennit({
      rivit: [netto(-0.02, 25), netto(-0.03, 14), { ...netto(100), myyntiKpl: 0, tili: 3001 }],
      maksutapa: Maksutapa.LASKU,
      pvm: '2026-06-01',
      otsikko: '',
      tilit: TILIT,
    });
    expect(v.map((x) => [x.tili, x.debet, x.kredit, x.alvProsentti])).toEqual([
      [1701, -6, 0, 0],
      [3000, 0, -2, 25],
      [3000, 0, -3, 14],
      [2939, 0, -1, 25],
    ]);
    for (const x of v) expect(x).not.toHaveProperty('selite');
  });
});
