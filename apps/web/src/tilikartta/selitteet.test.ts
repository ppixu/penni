import { oletusTilit } from '@penni/charts';
import { type TiliData, lataaKartta, lataaTili, tilityypit } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { omaSelite, ryhmanVihje, tilinSelite, tyypinSelite } from './selitteet.js';

describe('selitteet', () => {
  const kartta = lataaKartta(oletusTilit as TiliData[]);

  it('jokaisella Pennin tilikartan tilillä ja otsikolla on ohje', () => {
    expect(kartta.filter((t) => omaSelite(t) === undefined).map((t) => t.numero)).toEqual([]);
  });

  it('kartan ohje kulkee tilin mukana', () => {
    const tili = lataaTili({ numero: 7300, tyyppi: 'D', nimi: { fi: 'Pilvi' }, ohje: 'Oma ohje.' });
    expect(omaSelite(tili)).toBe('Oma ohje.');
  });

  it('Kitsaksen kartan tili saa selitteen vain alkuperäisellä nimellä', () => {
    const alkuperainen = lataaTili({ numero: 4010, tyyppi: 'D', nimi: { fi: 'Ostot 2' } });
    const oma = lataaTili({ numero: 4010, tyyppi: 'D', nimi: { fi: 'Ohjelmistot' } });
    expect(omaSelite(alkuperainen)).toBeTruthy();
    expect(omaSelite(oma)).toBeUndefined();
  });

  it('tilille ilman selitettä näytetään lähimmän otsikon selite otsikon nimellä', () => {
    const otsikko = lataaTili({ numero: 40, tyyppi: 'H3', nimi: { fi: 'Ostot' }, ohje: 'Ryhmä.' });
    const oma = lataaTili({ numero: 4099, tyyppi: 'D', nimi: { fi: 'Muut' } });
    expect(tilinSelite(oma, otsikko)).toBe('Ostot: Ryhmä.');
  });

  it('ryhmän vihje yhdistää selitteen ja sisällön', () => {
    const vastaavaa = kartta.find((t) => t.numero === 1 && t.otsikkotaso === 1);
    expect(ryhmanVihje(vastaavaa, ['Pysyvät vastaavat', 'Vaihtuvat vastaavat'])).toMatch(
      /^\S.*\n\nSisältää: Pysyvät vastaavat · Vaihtuvat vastaavat$/s,
    );
  });

  it('jokaisella tilityypillä on selite', () => {
    expect(tilityypit().filter((t) => !tyypinSelite(t.koodi))).toEqual([]);
  });
});
