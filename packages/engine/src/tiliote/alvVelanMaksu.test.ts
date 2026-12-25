import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { lataaKartta } from '../accounts/tili.js';
import type { StoredTosite } from '../resources/storage.js';
import { TositeTyyppi } from '../vouchers/enums.js';
import { alvVelanMaksuEhdotus } from './alvVelanMaksu.js';

const c = (n: number) => n as Cents;
const chart = lataaKartta([
  { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
  { numero: 2920, tyyppi: 'BV', nimi: { fi: 'Verovelka' } },
  { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Arvonlisäverovelka' } },
  { numero: 9900, tyyppi: 'DVE', nimi: { fi: 'Ennakkoverot' } },
]);
const vienti = (tili: number, debet: number, kredit: number, pvm: string, alvKoodi = 0) => ({
  tili,
  debet: c(debet),
  kredit: c(kredit),
  pvm,
  alvKoodi,
  alvProsentti: 0,
});
const tilitys: StoredTosite = {
  id: 10,
  pvm: '2026-09-30',
  tyyppi: TositeTyyppi.ALVLASKELMA,
  tila: 100,
  tunniste: 5,
  sarja: '',
  otsikko: 'Arvonlisävero 2026-07-01 – 2026-09-30',
  viennit: [vienti(2939, 50000, 0, '2026-09-30', 901), vienti(2920, 0, 50000, '2026-09-30', 901)],
};
const maksu = (id: number, pvm: string): StoredTosite => ({
  id,
  pvm,
  tyyppi: TositeTyyppi.MENO,
  tila: 100,
  tunniste: id,
  sarja: '',
  otsikko: 'maksu',
  viennit: [vienti(2920, 50000, 0, pvm), vienti(1910, 0, 50000, pvm)],
});
const rivi = (muutos: object = {}) => ({
  pvm: '2026-11-12',
  nimi: 'VEROHALLINTO',
  maara: c(-50000),
  ...muutos,
});

describe('alvVelanMaksuEhdotus', () => {
  it('suggests the tax liability account when the payment equals an unpaid VAT filing', () => {
    expect(alvVelanMaksuEhdotus(rivi(), [tilitys], chart)).toEqual({
      tili: 2920,
      alvKoodi: 0,
      alvProsentti: 0,
      otsikko: 'Arvonlisävero 2026-07-01 – 2026-09-30, maksu',
      lahdeTosite: 10,
      peruste: 'alvvelka',
    });
  });

  it('ignores other amounts, payees, incoming money and payments before the filing', () => {
    expect(alvVelanMaksuEhdotus(rivi({ maara: c(-49999) }), [tilitys], chart)).toBeUndefined();
    expect(alvVelanMaksuEhdotus(rivi({ nimi: 'KAUPPA OY' }), [tilitys], chart)).toBeUndefined();
    expect(alvVelanMaksuEhdotus(rivi({ maara: c(50000) }), [tilitys], chart)).toBeUndefined();
    expect(alvVelanMaksuEhdotus(rivi({ pvm: '2026-09-29' }), [tilitys], chart)).toBeUndefined();
  });

  it('ignores a filing that has already been paid', () => {
    const historia = [tilitys, maksu(11, '2026-11-10')];
    expect(alvVelanMaksuEhdotus(rivi(), historia, chart)).toBeUndefined();
  });

  it('pairs payments with filings by count when two periods have the same amount', () => {
    const toinen = { ...tilitys, id: 20, pvm: '2026-12-31', otsikko: 'Q4' };
    const historia = [tilitys, maksu(11, '2026-11-10'), toinen];
    expect(alvVelanMaksuEhdotus(rivi({ pvm: '2027-02-12' }), historia, chart)?.lahdeTosite).toBe(
      20,
    );
  });
});
