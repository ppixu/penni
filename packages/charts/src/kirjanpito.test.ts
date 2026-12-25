import { describe, expect, it } from 'vitest';
import {
  type KirjanpitoSyote,
  OLETUS_SYOTE,
  kelvollinenKausi,
  luoKirjanpidonSiemen,
  oletusAsetukset,
  oletusTilit,
  varmistaKirjanpitoSyote,
} from './index.js';

const SYOTE: KirjanpitoSyote = {
  nimi: 'Testiyritys',
  muoto: 'tmi',
  alvVelvollinen: true,
  kausiAlkaa: '2026-01-01',
  kausiLoppuu: '2026-12-31',
};

describe('luoKirjanpidonSiemen', () => {
  it('sisältää koko tilikartan, yhden tilikauden ja syötteen asetukset', () => {
    const siemen = luoKirjanpidonSiemen(SYOTE);
    expect(siemen.tilit).toHaveLength(oletusTilit.length);
    expect(siemen.tilikaudet).toEqual([{ alkaa: '2026-01-01', loppuu: '2026-12-31' }]);
    expect(siemen.asetukset).toMatchObject({
      Nimi: 'Testiyritys',
      muoto: 'tmi',
      AlvVelvollinen: 'true',
    });
  });
});

describe('varmistaKirjanpitoSyote', () => {
  it('hyväksyy kelvollisen syötteen, siistii nimen ja jättää vieraat kentät pois', () => {
    expect(varmistaKirjanpitoSyote({ ...SYOTE, nimi: '  Testiyritys ', polku: '/x' })).toEqual(
      SYOTE,
    );
    expect(varmistaKirjanpitoSyote(OLETUS_SYOTE)).toEqual(OLETUS_SYOTE);
  });

  it.each([
    ['ei oliota', null, /puuttuvat/],
    ['tyhjä nimi', { ...SYOTE, nimi: '  ' }, /nimi/],
    ['nimi ei ole merkkijono', { ...SYOTE, nimi: 5 }, /nimi/],
    ['valitsematon yritysmuoto', { ...SYOTE, muoto: '' }, /yritysmuoto/i],
    ['tuntematon yritysmuoto', { ...SYOTE, muoto: 'constructor' }, /yritysmuoto/i],
    ['alv ei ole totuusarvo', { ...SYOTE, alvVelvollinen: 'false' }, /arvonlisävero/i],
    ['päivä ei ole ISO-muotoa', { ...SYOTE, kausiAlkaa: '1.1.2026' }, /päivämäärä/],
    ['päivää ei ole kalenterissa', { ...SYOTE, kausiLoppuu: '2026-02-30' }, /päivämäärä/],
    ['kausi päättyy ennen alkua', { ...SYOTE, kausiLoppuu: '2025-12-31' }, /18 kuukautta/],
    ['kausi on liian pitkä', { ...SYOTE, kausiLoppuu: '2027-12-31' }, /18 kuukautta/],
  ])('hylkää: %s', (_nimi, syote, viesti) => {
    expect(() => varmistaKirjanpitoSyote(syote)).toThrow(viesti);
  });
});

it('kelvollinenKausi sallii enintään 18 kuukautta', () => {
  expect(kelvollinenKausi('2026-01-01', '2027-06-30')).toBe(true);
  expect(kelvollinenKausi('2026-01-01', '2027-07-01')).toBe(false);
  expect(kelvollinenKausi('2026-01-15', '2027-07-14')).toBe(true);
  expect(kelvollinenKausi('2026-01-15', '2027-07-15')).toBe(false);
  expect(kelvollinenKausi('2026-08-31', '2028-02-29')).toBe(true);
  expect(kelvollinenKausi('2026-01-01', '2027-08-31')).toBe(false);
  expect(kelvollinenKausi('', '2026-12-31')).toBe(false);
});

it('toiminimen nimike on lyhyt', () => {
  expect((oletusAsetukset.muodot as Record<string, { fi: string }>).tmi?.fi).toBe('Toiminimi');
});
