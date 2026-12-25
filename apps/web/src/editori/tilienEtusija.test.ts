import { TositeTyyppi, lataaKartta } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { etusijajarjestys, tilienEtusija } from './tilienEtusija.js';

const KARTTA = lataaKartta([
  { numero: 10, tyyppi: 'ARP', nimi: { fi: 'Pankki' } },
  { numero: 20, tyyppi: 'D', nimi: { fi: 'Kulut' } },
  { numero: 30, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
  { numero: 31, tyyppi: 'C', nimi: { fi: 'Muu tulo' } },
  { numero: 40, tyyppi: 'DP', nimi: { fi: 'Poistot' } },
]);
const jarjestys = (tyyppi: number, tasaava: boolean) =>
  etusijajarjestys(KARTTA, tilienEtusija(tyyppi, tasaava)).map((t) => t.numero);

describe('tilienEtusija', () => {
  it('Meno: kulutilit ensin, muuten järjestys säilyy', () => {
    expect(jarjestys(TositeTyyppi.MENO, false)).toEqual([20, 40, 10, 30, 31]);
  });
  it('Tulo: tulotilit ensin', () => {
    expect(jarjestys(TositeTyyppi.TULO, false)).toEqual([30, 31, 10, 20, 40]);
  });
  it('tasaava rivi: pankkitilit ensin', () => {
    expect(jarjestys(TositeTyyppi.TULO, true)).toEqual([10, 20, 30, 31, 40]);
  });
  it('muu tyyppi: järjestys ennallaan', () => {
    expect(jarjestys(TositeTyyppi.MUISTIO, false)).toEqual([10, 20, 30, 31, 40]);
  });
});
