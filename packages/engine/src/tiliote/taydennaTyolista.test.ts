import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import type { Kuittilahde } from './tasmaytaTiliote.js';
import { taydennaTyolista } from './taydennaTyolista.js';
import type { TyolistaRivi } from './tyolista.js';

// Cents on brändätty tyyppi (@penni/euro); testien literaalit tarvitsevat pienen castin.
const c = (n: number): Cents => n as Cents;
const ASETUKSET = { omistajanNimet: ['Matti Meikäläinen'] };

const rivi = (
  avain: string,
  pvm: string,
  nimi: string,
  maara: number,
  muuta: Partial<TyolistaRivi> = {},
): TyolistaRivi => ({
  avain,
  tapahtuma: { pvm, nimi, maara: c(maara) },
  tila: 'kuittiPuuttuu',
  valittu: true,
  ...muuta,
});

const kuitti = (tiedosto: string, summa: number, pvm: string, myyja = 'Muu Oy'): Kuittilahde => ({
  tiedosto,
  kuitti: { valuutta: 'EUR', alv: [], myyja, pvm, bruttoSumma: c(summa) },
});

describe('taydennaTyolista', () => {
  it('antaa kuitin riville, jolta se puuttuu, eikä koske tiliin tai valintaan', () => {
    const muu = rivi('b', '2026-06-03', 'TOINEN OY', -900);
    const k = kuitti('kuva.jpg', 1500, '2026-06-02');
    const tulos = taydennaTyolista(
      {
        rivit: [
          rivi('a', '2026-06-02', 'KAHVILA AAMU', -1500, { tili: 7690, valittu: false }),
          muu,
        ],
        kuitit: [],
      },
      [k],
      ASETUKSET,
    );
    expect(tulos.rivit[0]).toMatchObject({
      tila: 'valmis',
      kuitti: k,
      tili: 7690,
      valittu: false,
    });
    expect(tulos.rivit[1]).toBe(muu);
    expect(tulos.kuitit).toEqual([]);
  });

  it('ei korvaa rivin kuittia eikä omaa liitettä, vaan jättää kuitin ilman tapahtumaa', () => {
    const vanha = kuitti('vanha.pdf', 1500, '2026-06-02');
    const rivit = [
      rivi('a', '2026-06-02', 'KAHVILA', -1500, { tila: 'valmis', kuitti: vanha }),
      // Valmis ilman kuittia = käyttäjä on lisännyt oman tiedoston.
      rivi('b', '2026-06-02', 'KAHVILA', -1500, { tila: 'valmis' }),
    ];
    const k = kuitti('kuva.jpg', 1500, '2026-06-02');
    const tulos = taydennaTyolista({ rivit, kuitit: [] }, [k], ASETUKSET);
    expect(tulos.rivit).toEqual(rivit);
    expect(tulos.kuitit).toEqual([k]);
  });

  it('samansuuruisista riveistä kuitin saa päivältään lähin, luettiinpa kuvat missä järjestyksessä vain', () => {
    const rivit = [
      rivi('a', '2026-06-03', 'KAHVILA', -1500),
      rivi('b', '2026-06-05', 'KAHVILA', -1500),
    ];
    const kolmas = kuitti('3.jpg', 1500, '2026-06-03');
    const viides = kuitti('5.jpg', 1500, '2026-06-05');
    const tulos = taydennaTyolista({ rivit, kuitit: [] }, [viides, kolmas], ASETUKSET);
    expect(tulos.rivit.map((r) => r.kuitti?.tiedosto)).toEqual(['3.jpg', '5.jpg']);
  });

  it('tarkka summa voittaa nimen, vaikka nimellä täsmäävä kuitti luettiin ensin', () => {
    const tyolista = { rivit: [rivi('a', '2026-06-03', 'KAHVILA AAMU', -1500)], kuitit: [] };
    const nimella = kuitti('nimi.jpg', 1200, '2026-06-03', 'Kahvila Aamu Oy');
    const summalla = kuitti('summa.jpg', 1500, '2026-06-03');
    const tulos = taydennaTyolista(tyolista, [nimella, summalla], ASETUKSET);
    expect(tulos.rivit[0]).toMatchObject({ tila: 'valmis', kuitti: summalla });
    expect(tulos.kuitit).toEqual([nimella]);

    // Kesken luvun nimellä ei täsmätä: kuitti jää odottamaan eikä näy vielä missään.
    expect(taydennaTyolista(tyolista, [nimella], ASETUKSET, { vainSummalla: true })).toBe(tyolista);
    expect(taydennaTyolista(tyolista, [nimella], ASETUKSET).rivit[0]?.tila).toBe('nimitasmays');
  });

  it('jo kirjattu rivi pitää tilansa; tällä käynnillä tehdyn luonnoksen kuitti jää näkyviin', () => {
    const kirjassa = rivi('a', '2026-06-02', 'KAHVILA', -1500, {
      tila: 'joKirjattu',
      valittu: false,
      kirjattuTunniste: '2026-12',
      kirjattuTosite: 4,
    });
    const luonnos = rivi('b', '2026-06-20', 'KIRJAKAUPPA', -900, {
      tila: 'joKirjattu',
      valittu: false,
      kirjattuTosite: 5,
      kirjattuLuonnos: true,
    });
    // Lähin rivi on luonnos, joten kuittia ei tarjota kauempana olevalle samansuuruiselle.
    const kauempi = rivi('c', '2026-06-24', 'KIRJAKAUPPA', -900);
    const kirjatun = kuitti('1.jpg', 1500, '2026-06-02');
    const luonnoksen = kuitti('2.jpg', 900, '2026-06-20');
    const tulos = taydennaTyolista(
      { rivit: [kirjassa, luonnos, kauempi], kuitit: [] },
      [kirjatun, luonnoksen],
      ASETUKSET,
    );
    expect(tulos.rivit).toEqual([{ ...kirjassa, kuitti: kirjatun }, luonnos, kauempi]);
    expect(tulos.kuitit).toEqual([luonnoksen]);
  });

  it('omistajan liikkeelle ei tarjota kuittia nimen perusteella', () => {
    const rivit = [
      rivi('a', '2026-06-02', 'MEIKÄLÄINEN MATTI', -1500, { tila: 'omaPaaoma', valittu: false }),
    ];
    const k = kuitti('kuva.jpg', 100, '2026-06-02', 'Matti Meikäläinen');
    expect(taydennaTyolista({ rivit, kuitit: [] }, [k], ASETUKSET)).toEqual({
      rivit,
      kuitit: [k],
    });
  });

  it('ohittaa kuitit, jotka ovat jo rivillä tai ilman tapahtumaa (irrotettu ei palaa riville)', () => {
    const irrotettu = kuitti('kuva.jpg', 1500, '2026-06-02');
    const tyolista = {
      rivit: [rivi('a', '2026-06-02', 'KAHVILA', -1500)],
      kuitit: [irrotettu],
    };
    expect(taydennaTyolista(tyolista, [irrotettu], ASETUKSET)).toBe(tyolista);
  });
});
