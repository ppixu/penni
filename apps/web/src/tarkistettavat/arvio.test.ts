import {
  type Asetukset,
  type ListattuTosite,
  TositeTila,
  TositeTyyppi,
  type TositeVienti,
  lataaKartta,
  muodostaValidointiKonteksti,
} from '@penni/engine';
import { Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { type ArvioKonteksti, alvTeksti, arvioiLuonnos, rivinSumma, vastatilit } from './arvio.js';

const chart = lataaKartta([
  { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
  { numero: 1763, tyyppi: 'AL', nimi: { fi: 'Alv-saatava' } },
  { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
  { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
  { numero: 7800, tyyppi: 'D', nimi: { fi: 'Toimistotarvikkeet' } },
  { numero: 8030, tyyppi: 'D', nimi: { fi: 'Pankin palvelumaksut' } },
]);
function konteksti(asetukset: Asetukset = {}): ArvioKonteksti {
  return {
    ctx: muodostaValidointiKonteksti(chart, [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }], {
      AlvVelvollinen: 'true',
      ...asetukset,
    }),
    tilit: new Map(chart.map((t) => [t.numero, t])),
  };
}

/** Vienti: positiivinen summa debetiin, negatiivinen kreditiin. */
const v = (tili: number, snt: number, alvKoodi = 0, alvProsentti = 0): TositeVienti => ({
  tili,
  debet: Euro.fromCents(Math.max(snt, 0)),
  kredit: Euro.fromCents(Math.max(-snt, 0)),
  pvm: '2026-03-02',
  alvKoodi,
  alvProsentti,
});
const luonnos = (muutos: Partial<ListattuTosite> = {}): ListattuTosite => ({
  id: 1,
  pvm: '2026-03-02',
  tyyppi: TositeTyyppi.MENO,
  tila: TositeTila.LUONNOS,
  tunniste: 0,
  sarja: '',
  otsikko: 'Kahvit',
  viennit: [v(7800, 1000), v(1910, -1000)],
  liitteita: 1,
  ...muutos,
});
const arvioi = (muutos: Partial<ListattuTosite>, asetukset?: Asetukset) =>
  arvioiLuonnos(luonnos(muutos), konteksti(asetukset));

describe('arvioiLuonnos', () => {
  it('kuitillinen, täsmäävä meno on valmis kirjattavaksi', () => {
    expect(arvioi({})).toEqual({ tila: 'valmis' });
  });

  it('puuttuva tili ja puuttuva kirjaus estävät', () => {
    expect(arvioi({ viennit: [v(1910, -1000)] })).toEqual({ tila: 'estetty', syy: 'Tili puuttuu' });
    expect(arvioi({ viennit: [] })).toEqual({
      tila: 'estetty',
      syy: 'Tili ja summa puuttuvat',
    });
    expect(arvioi({ viennit: [v(9999, 1000), v(1910, -1000)] })).toEqual({
      tila: 'estetty',
      syy: 'Tiliä ei ole tilikartassa',
    });
  });

  it('muistio ilman summia: selite tai liite riittää, mutta käyttäjä valitsee sen itse', () => {
    const muistio = { tyyppi: TositeTyyppi.MUISTIO, viennit: [], liitteita: 0 };
    const katso = { tila: 'katso', syyt: ['Muistio ilman summia'] };
    expect(arvioi(muistio)).toEqual(katso);
    expect(arvioi({ ...muistio, otsikko: '', liitteita: 1 })).toEqual(katso);
    expect(arvioi({ ...muistio, otsikko: ' ' })).toEqual({
      tila: 'estetty',
      syy: 'Selite puuttuu',
    });
  });

  it('täsmäämätön, lukittu ja alv-ilmoitettu estävät', () => {
    expect(arvioi({ viennit: [v(7800, 1000), v(1910, -900)] })).toEqual({
      tila: 'estetty',
      syy: 'Ei täsmää',
    });
    expect(arvioi({}, { TilitPaatetty: '2026-03-31' })).toEqual({
      tila: 'estetty',
      syy: 'Päivä osuu lukittuun kauteen',
    });
    expect(
      arvioi(
        { viennit: [v(7800, 1000, 21, 25.5), v(1910, -1000)] },
        { AlvIlmoitettu: '2026-03-31' },
      ),
    ).toEqual({ tila: 'estetty', syy: 'Alv-kausi on jo ilmoitettu' });
  });

  it('puuttuva kuitti pyytää katsomaan vain, kun kuittia odotetaan', () => {
    expect(arvioi({ liitteita: 0 })).toEqual({ tila: 'katso', syyt: ['Kuitti puuttuu'] });
    expect(arvioi({ liitteita: 0, viennit: [v(8030, 850), v(1910, -850)] })).toEqual({
      tila: 'valmis',
    });
    expect(
      arvioi({
        liitteita: 0,
        tyyppi: TositeTyyppi.TULO,
        viennit: [v(1910, 5000), v(3000, -5000)],
      }),
    ).toEqual({ tila: 'valmis' });
  });

  it('vahvistettava rike ja nurinpäin oleva kirjaus pyytävät katsomaan', () => {
    expect(
      arvioi({ viennit: [v(7800, 1000, 21, 25.5), v(1910, -1000)] }, { AlvVelvollinen: 'false' }),
    ).toEqual({ tila: 'katso', syyt: ['Alv-kirjaus alv-vapaalle kaudelle'] });
    expect(arvioi({ viennit: [v(7800, -1000), v(1910, 1000)] })).toEqual({
      tila: 'katso',
      syyt: ['Debet ja kredit näyttävät olevan väärin päin'],
    });
  });

  it('laskuluonnos kirjataan laskun sivulla', () => {
    for (const tyyppi of [TositeTyyppi.MYYNTILASKU, TositeTyyppi.MAKSUMUISTUTUS])
      expect(arvioi({ tyyppi, tila: TositeTila.VALMISLASKU, viennit: [] })).toEqual({
        tila: 'estetty',
        syy: 'Kirjataan laskun sivulla',
        lasku: true,
      });
    // Hyvityslaskulla ei ole luonnosnäkymää: sen rivi vie tositteeseen.
    expect(arvioi({ tyyppi: TositeTyyppi.HYVITYSLASKU })).toEqual({
      tila: 'estetty',
      syy: 'Laskua ei voi kirjata tästä',
    });
  });

  it('palkka-ajo ja järjestelmän laskelma jäävät omiin toimintoihinsa', () => {
    expect(arvioi({ tyyppi: TositeTyyppi.PALKKA, palkka: {} as never })).toEqual({
      tila: 'estetty',
      syy: 'Kirjataan palkanmaksun sivulla',
    });
    expect(arvioi({ tyyppi: TositeTyyppi.ALVLASKELMA })).toMatchObject({ tila: 'estetty' });
    expect(arvioi({ tyyppi: TositeTyyppi.KULULASKU })).toMatchObject({ tila: 'estetty' });
  });

  it('käsin tehty palkkatosite kirjataan vasta, kun käyttäjä valitsee sen', () => {
    expect(arvioi({ tyyppi: TositeTyyppi.PALKKA })).toEqual({
      tila: 'katso',
      syyt: ['Palkka: tarkista summat'],
    });
  });

  it('tiliote ilman vientejä kelpaa, kun sillä on tiliotteen tiedot', () => {
    const tiliote = { tili: 1910, alkupvm: '2026-03-01', loppupvm: '2026-03-31' };
    expect(arvioi({ tyyppi: TositeTyyppi.TILIOTE, viennit: [], tiliote })).toEqual({
      tila: 'valmis',
    });
    expect(arvioi({ tyyppi: TositeTyyppi.TILIOTE, viennit: [] })).toEqual({
      tila: 'estetty',
      syy: 'Tiliotteen tiedot puuttuvat',
    });
  });
});

describe('rivin tiedot', () => {
  const { tilit } = konteksti();
  const verollinen = luonnos({
    viennit: [v(7800, 1000, 21, 25.5), v(1763, 255, 221, 25.5), v(1910, -1255)],
  });

  it('näyttää kirjaustilin, ei pankkia eikä alv-vientiä', () => {
    expect(vastatilit(verollinen, tilit)).toEqual(['7800 Toimistotarvikkeet']);
    expect(vastatilit(luonnos({ viennit: [v(1910, -100)] }), tilit)).toEqual([]);
  });

  it('siirrossa näytetään pankkitilit, kun muita ei ole', () => {
    const siirto = luonnos({ tyyppi: TositeTyyppi.SIIRTO, viennit: [v(1910, 5), v(1910, -5)] });
    expect(vastatilit(siirto, tilit)).toEqual(['1910 Pankkitili']);
  });

  it('alv-kannat ja veroton', () => {
    expect(alvTeksti(verollinen)).toBe('25,5 %');
    expect(alvTeksti(luonnos())).toBe('');
  });

  it('summa on rahan suunta: meno miinuksella, tulo plussalla', () => {
    expect(rivinSumma(verollinen, tilit)).toEqual({ summa: -1255, suunta: true });
    expect(
      rivinSumma(
        luonnos({ tyyppi: TositeTyyppi.TULO, viennit: [v(1910, 500), v(3000, -500)] }),
        tilit,
      ),
    ).toEqual({ summa: 500, suunta: true });
    expect(
      rivinSumma(
        luonnos({ tyyppi: TositeTyyppi.SIIRTO, viennit: [v(1910, 5), v(1910, -5)] }),
        tilit,
      ),
    ).toEqual({ summa: 5, suunta: false });
  });

  it('laskuluonnoksen summa lasketaan riveistä', () => {
    const lasku = luonnos({
      tyyppi: TositeTyyppi.MYYNTILASKU,
      viennit: [],
      rivit: [{ myyntiKpl: 2, aNetto: 100, alvKoodi: 11, alvProsentti: 25.5 }],
    });
    expect(rivinSumma(lasku, tilit)).toEqual({ summa: 25100, suunta: true });
  });
});
