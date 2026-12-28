import { TositeTyyppi } from '@penni/engine';
import { Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { uusiRivi } from './reducer.js';
import { tasmaysohje } from './tasmaysohje.js';

const rivi = (tili: number | undefined, debet: number, kredit: number) =>
  uusiRivi({
    ...(tili !== undefined ? { tili } : {}),
    debetSnt: Euro.fromCents(debet),
    kreditSnt: Euro.fromCents(kredit),
    alvKoodi: 0,
    alvProsentti: 0,
    bruttoSyotto: true,
  });
const ohje = (tyyppi: number, ...rows: ReturnType<typeof rivi>[]) => tasmaysohje({ tyyppi, rows });
const { MENO, TULO, SIIRTO } = TositeTyyppi;

describe('tasmaysohje', () => {
  it('maksun puoli puuttuu: kysyy tiliä ja tarjoaa rivin', () => {
    expect(ohje(MENO, rivi(7800, 100, 0))).toEqual({
      teksti: 'Valitse vielä, miltä tililtä maksoit.',
      lisaaRivi: true,
    });
    expect(ohje(TULO, rivi(3000, 0, 100))).toEqual({
      teksti: 'Valitse vielä, mille tilille raha tuli.',
      lisaaRivi: true,
    });
  });

  it('toinen puoli puuttuu', () => {
    expect(ohje(MENO, rivi(1900, 0, 100))).toEqual({
      teksti: 'Valitse vielä vastatili.',
      lisaaRivi: true,
    });
  });

  it('tilitön summa neuvotaan ensin, uutta riviä ei tarvita', () => {
    expect(ohje(MENO, rivi(undefined, 100, 0))).toEqual({
      teksti: 'Valitse vielä tili riville 1.',
      lisaaRivi: false,
    });
    expect(ohje(MENO, rivi(7800, 100, 0), rivi(undefined, 0, 100))).toEqual({
      teksti: 'Valitse vielä, miltä tililtä maksoit.',
      lisaaRivi: false,
    });
  });

  it('valittu vastatili ilman summaa', () => {
    expect(ohje(MENO, rivi(7800, 100, 0), rivi(1900, 0, 0))).toEqual({
      teksti: 'Lisää vielä summa riville 2.',
      lisaaRivi: false,
    });
  });

  it('tyhjä, molemmat puolet tai muu tositelaji: ei neuvoa', () => {
    expect(ohje(MENO, rivi(undefined, 0, 0))).toBeNull();
    expect(ohje(MENO, rivi(7800, 100, 0), rivi(1900, 0, 90))).toBeNull();
    expect(ohje(SIIRTO, rivi(1900, 100, 0))).toBeNull();
  });
});
