import { expect, it } from 'vitest';
import { osuuArkisanaan } from './arkisanat.js';

it.each([
  ['bensa', 'Polttoaineet ja lataus'],
  ['Taksi ', 'Matkaliput'],
  ['parkki', 'Pysäköinti ja tiemaksut'],
  ['lounas', 'Edustuskulut'],
  ['paperi', 'Toimistotarvikkeet'],
  ['käteinen', 'Käteisvarat'],
  ['kassa', 'Käteisvarat'],
  ['läp', 'IT-laitteet ja tarvikkeet'],
])('%s → %s', (haku, tili) => expect(osuuArkisanaan(tili, haku)).toBe(true));

it('ei osu muuhun tiliin eikä kahteen kirjaimeen', () => {
  expect(osuuArkisanaan('Vakuutukset', 'bensa')).toBe(false);
  expect(osuuArkisanaan('Polttoaineet ja lataus', 'be')).toBe(false);
  expect(osuuArkisanaan('Polttoaineet ja lataus', '')).toBe(false);
});
