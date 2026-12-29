import { type StoredTosite, lataaKartta } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { maksamatonAlv } from './maksamatonAlv.js';

const TILIT = lataaKartta([
  { numero: 2920, tyyppi: 'BV', nimi: { fi: 'Verovelka' } },
  { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
]);
const tilitys = (kausi: string, vero: number) =>
  ({
    otsikko: `Arvonlisävero ${kausi}`,
    viennit: [
      { tili: 2939, debet: Math.abs(vero), kredit: 0 },
      { tili: 2920, debet: vero < 0 ? -vero : 0, kredit: vero > 0 ? vero : 0 },
    ],
  }) as unknown as StoredTosite;
const Q2 = tilitys('2026-04-01 – 2026-06-30', 100_00);
const Q3 = tilitys('2026-07-01 – 2026-09-30', 250_00);

describe('maksamatonAlv', () => {
  it('uusin lukittu kausi, kun velkaa on jäljellä', () => {
    expect(maksamatonAlv([Q3, Q2], TILIT, 250_00 as Cents)).toEqual({
      kausi: { alkupvm: '2026-07-01', loppupvm: '2026-09-30' },
      maksettava: 250_00,
    });
  });
  it('maksettu, palautus tai ei lukittuja: null', () => {
    expect(maksamatonAlv([Q3, Q2], TILIT, 0 as Cents)).toBeNull();
    const palautus = tilitys('2026-07-01 – 2026-09-30', -50_00);
    expect(maksamatonAlv([palautus], TILIT, 0 as Cents)).toBeNull();
    expect(maksamatonAlv([], TILIT, 900 as Cents)).toBeNull();
  });
});
