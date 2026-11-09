import { oletusTilit } from '@penni/charts';
import { type TiliData, type TositeVienti, lataaKartta } from '@penni/engine';
import { Euro } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import {
  alaryhmanOtsikko,
  alkunakyma,
  etuliitteenNumero,
  kayttovali,
  kokoaTilienKaytto,
  lueTiliHaku,
  ryhmanOtsikko,
  ryhmienEtuliitteet,
  ryhmitteleTilit,
  tasmaaTiliHakuun,
  tiliRajauksessa,
  tilinEtuliite,
  tilinRyhmat,
  tilitNakymassa,
  vertaaTilinumeroita,
} from './tilinakyma.js';

function vienti(tili: number, pvm: string): TositeVienti {
  return {
    tili,
    debet: Euro.fromCents(100),
    kredit: Euro.fromCents(0),
    pvm,
    alvKoodi: 0,
    alvProsentti: 0,
  };
}

describe('kokoaTilienKaytto', () => {
  it('laskee tilikohtaisen viimeisimmän päivän ja kirjausmäärän', () => {
    const kaytto = kokoaTilienKaytto([
      vienti(3000, '2026-02-01'),
      vienti(1910, '2026-03-15'),
      vienti(3000, '2026-04-10'),
      vienti(3000, '2026-01-05'),
    ]);
    expect(kaytto.get(3000)).toEqual({ viimeksi: '2026-04-10', maara: 3 });
    expect(kaytto.get(1910)).toEqual({ viimeksi: '2026-03-15', maara: 1 });
    expect(kaytto.has(4000)).toBe(false);
  });

  it('tyhjästä tulee tyhjä', () => {
    expect(kokoaTilienKaytto([]).size).toBe(0);
  });
});

describe('kayttovali', () => {
  it('kattaa kaksi viimeisintä tilikautta alkamisjärjestyksessä', () => {
    expect(
      kayttovali([
        { alkaa: '2026-01-01', loppuu: '2026-12-31' },
        { alkaa: '2024-01-01', loppuu: '2024-12-31' },
        { alkaa: '2025-01-01', loppuu: '2025-12-31' },
      ]),
    ).toEqual({ alkupvm: '2025-01-01', loppupvm: '2026-12-31' });
  });

  it('yksi tilikausi riittää; ilman tilikausia ei väliä', () => {
    expect(kayttovali([{ alkaa: '2026-01-01', loppuu: '2026-12-31' }])).toEqual({
      alkupvm: '2026-01-01',
      loppupvm: '2026-12-31',
    });
    expect(kayttovali([])).toBeNull();
  });

  it('seuraa valittua tilikautta: valittu ja sitä edeltävä', () => {
    const kaudet = [
      { alkaa: '2024-01-01', loppuu: '2024-12-31' },
      { alkaa: '2025-01-01', loppuu: '2025-12-31' },
      { alkaa: '2026-01-01', loppuu: '2026-12-31' },
    ];
    expect(kayttovali(kaudet, '2025-01-01')).toEqual({
      alkupvm: '2024-01-01',
      loppupvm: '2025-12-31',
    });
    expect(kayttovali(kaudet, '2024-01-01')).toEqual({
      alkupvm: '2024-01-01',
      loppupvm: '2024-12-31',
    });
  });
});

describe('alkunakyma', () => {
  it('suosikit ensin, sitten käytetyt, muuten kaikki', () => {
    expect(alkunakyma(2, 5)).toBe('suosikit');
    expect(alkunakyma(0, 5)).toBe('viimeksi');
    expect(alkunakyma(0, 0)).toBe('kaikki');
  });
});

describe('tasmaaTiliHakuun', () => {
  const tili = { numero: 3000, nimi: 'Myynti' };
  it('numerohaku on etuliite, tekstihaku osajono ilman kirjainkokoa', () => {
    expect(tasmaaTiliHakuun(tili.numero, tili.nimi, '30')).toBe(true);
    expect(tasmaaTiliHakuun(tili.numero, tili.nimi, '00')).toBe(false);
    expect(tasmaaTiliHakuun(tili.numero, tili.nimi, 'YYN')).toBe(true);
    expect(tasmaaTiliHakuun(tili.numero, tili.nimi, 'osto')).toBe(false);
    expect(tasmaaTiliHakuun(tili.numero, tili.nimi, '  ')).toBe(true);
  });
});

describe('lueTiliHaku', () => {
  it('hyväksyy positiivisen kokonaisluvun numerona tai merkkijonona', () => {
    expect(lueTiliHaku(4000)).toBe(4000);
    expect(lueTiliHaku('4000')).toBe(4000);
  });

  it('hylkää puuttuvan, nollan, desimaalin ja tekstin', () => {
    for (const arvo of [undefined, null, 0, -1, 40.5, '', 'abc', '40a', {}]) {
      expect(lueTiliHaku(arvo)).toBeUndefined();
    }
  });
});

describe('tilitNakymassa', () => {
  const lehdet = lataaKartta([
    { numero: 4000, tyyppi: 'D', nimi: { fi: 'Ostot' } },
    { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
    { numero: 7690, tyyppi: 'D', nimi: { fi: 'Atk' } },
  ]);
  const kaytto = new Map([
    [4000, { viimeksi: '2026-06-01', maara: 2 }],
    [7690, { viimeksi: '2026-09-01', maara: 1 }],
  ]);
  const numerot = (t: readonly { numero: number }[]) => t.map((x) => x.numero);

  it('suosikit numerojärjestyksessä', () => {
    const tilit = tilitNakymassa(lehdet, 'suosikit', {
      suosikit: new Set([7690, 1910]),
      piilotetut: new Set(),
      kaytto,
    });
    expect(numerot(tilit)).toEqual([1910, 7690]);
  });

  it('viimeksi käytetyt uusin ensin, piilotetut pois', () => {
    expect(
      numerot(
        tilitNakymassa(lehdet, 'viimeksi', { suosikit: new Set(), piilotetut: new Set(), kaytto }),
      ),
    ).toEqual([7690, 4000]);
    expect(
      numerot(
        tilitNakymassa(lehdet, 'viimeksi', {
          suosikit: new Set(),
          piilotetut: new Set([7690]),
          kaytto,
        }),
      ),
    ).toEqual([4000]);
  });

  it('kaikki numerojärjestyksessä ilman piilotettuja, ellei niitä pyydetä', () => {
    const asetukset = { suosikit: new Set<number>(), piilotetut: new Set([4000]), kaytto };
    expect(numerot(tilitNakymassa(lehdet, 'kaikki', asetukset))).toEqual([1910, 7690]);
    expect(
      numerot(tilitNakymassa(lehdet, 'kaikki', { ...asetukset, naytaPiilotetut: true })),
    ).toEqual([1910, 4000, 7690]);
  });
});

describe('ryhmanOtsikko ja ryhmitteleTilit', () => {
  // Synteettinen otsikkopuu: H1 ja H2 samassa kohdassa (1/10, 3/3), H2 ennen ryhmän loppua
  // (239, 24) ja H3 H2:n alla (5).
  const kartta = lataaKartta([
    { numero: 1, tyyppi: 'H1', nimi: { fi: 'Varat' } },
    { numero: 10, tyyppi: 'H2', nimi: { fi: 'Käyttöomaisuus' } },
    { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Käyttötili' } },
    { numero: 2, tyyppi: 'H1', nimi: { fi: 'Pääoma ja velat' } },
    { numero: 239, tyyppi: 'H2', nimi: { fi: 'Muu pääoma' } },
    { numero: 24, tyyppi: 'H2', nimi: { fi: 'Varaukset' } },
    { numero: 3, tyyppi: 'H1', nimi: { fi: 'Tulot ja menot' } },
    { numero: 3, tyyppi: 'H2', nimi: { fi: 'Liikevaihto' } },
    { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Palvelumyynti' } },
    { numero: 5, tyyppi: 'H2', nimi: { fi: 'Palkkamenot' } },
    { numero: 5, tyyppi: 'H3', nimi: { fi: 'Kuukausipalkat' } },
    { numero: 6100, tyyppi: 'D', nimi: { fi: 'Vakuutusmaksut' } },
    { numero: 68, tyyppi: 'H2', nimi: { fi: 'Kulujaksotukset' } },
  ]);

  it('valitsee ryhmän alkuun osuvan otsikon, H2 ennen H1:tä, ei H3:a', () => {
    expect(ryhmanOtsikko(kartta, 1)).toBe('Varat');
    expect(ryhmanOtsikko(kartta, 2)).toBe('Pääoma ja velat');
    expect(ryhmanOtsikko(kartta, 3)).toBe('Liikevaihto');
    expect(ryhmanOtsikko(kartta, 5)).toBe('Palkkamenot');
  });

  it('perii edellisen otsikon, kun ryhmän alussa ei ole omaa (68 alkaa vasta 6800:sta)', () => {
    expect(ryhmanOtsikko(kartta, 6)).toBe('Palkkamenot');
  });

  it('on tyhjä, kun ennen ryhmää ei ole otsikkoa', () => {
    expect(ryhmanOtsikko(lataaKartta([{ numero: 1900, tyyppi: 'ARP' }]), 1)).toBe('');
  });

  it('ryhmittelee tilit kahdelle tasolle: ensimmäinen numero ja kaksi ensimmäistä', () => {
    const lehdet = kartta.filter((t) => t.otsikkotaso === 0);
    expect(
      ryhmitteleTilit(lehdet, kartta).map((r) => [
        r.etuliite,
        r.nimi,
        r.tilit.map((t) => t.numero),
        r.alaryhmat.map((a) => [a.etuliite, a.tilit.map((t) => t.numero)]),
      ]),
    ).toEqual([
      ['1', 'Varat', [1900], [['19', [1900]]]],
      ['3', 'Liikevaihto', [3000], [['30', [3000]]]],
      ['6', 'Palkkamenot', [6100], [['61', [6100]]]],
    ]);
  });

  it('viisinumeroinen tili ei toista ryhmää: 29391 kuuluu 2939:n perään (Kitsaksen järjestys)', () => {
    const tilit = lataaKartta([
      { numero: 3000, tyyppi: 'CL' },
      { numero: 29391, tyyppi: 'BL' },
      { numero: 2939, tyyppi: 'BL' },
      { numero: 2940, tyyppi: 'BL' },
      { numero: 10001, tyyppi: 'A' },
      { numero: 1910, tyyppi: 'ARP' },
    ]);
    const ryhmat = ryhmitteleTilit(tilit, []);
    expect(ryhmat.map((r) => r.etuliite)).toEqual(['1', '2', '3']);
    expect(ryhmat[0]?.alaryhmat.map((a) => a.etuliite)).toEqual(['10', '19']);
    expect(ryhmat[1]?.tilit.map((t) => t.numero)).toEqual([2939, 29391, 2940]);
    expect(ryhmienEtuliitteet(ryhmat)).toEqual(['1', '10', '19', '2', '29', '3', '30']);
  });
});

describe('alaryhmanOtsikko', () => {
  // Synteettinen otsikkopuu; kommenteissa otsikon kattama väli.
  const kartta = lataaKartta([
    { numero: 1, tyyppi: 'H1', nimi: { fi: 'Omaisuus' } },
    { numero: 10, tyyppi: 'H2', nimi: { fi: 'Pitkäaikainen omaisuus' } }, // 10–15
    { numero: 11, tyyppi: 'H3', nimi: { fi: 'Koneet ja laitteet' } }, // 11–13
    { numero: 110, tyyppi: 'H4', nimi: { fi: 'Tietokoneet' } }, // 110–115: vain osa 11:stä
    { numero: 115, tyyppi: 'H4', nimi: { fi: 'Työkalut' } }, // 115–12
    { numero: 12, tyyppi: 'H4', nimi: { fi: 'Kulkuneuvot' } }, // 12–13: koko 12
    { numero: 13, tyyppi: 'H3', nimi: { fi: 'Lainasaamiset' } }, // 13–135: vain osa 13:sta
    { numero: 135, tyyppi: 'H3', nimi: { fi: 'Osuudet' } }, // 135–15
    { numero: 15, tyyppi: 'H2', nimi: { fi: 'Lyhytaikainen omaisuus' } }, // 15–2
    { numero: 2, tyyppi: 'H1', nimi: { fi: 'Rahoituksen lähteet' } },
    { numero: 20, tyyppi: 'H2', nimi: { fi: 'Omat varat' } }, // 20–239: vain osa 23:sta
    { numero: 23, tyyppi: 'H3', nimi: { fi: 'Kertyneet voitot' } }, // 23–235
    { numero: 235, tyyppi: 'H3', nimi: { fi: 'Kauden voitto' } }, // 235–239
    { numero: 239, tyyppi: 'H2', nimi: { fi: 'Vähemmistön osuus' } }, // 239–9
    { numero: 9, tyyppi: 'H1', nimi: { fi: 'Rahoitus' } },
    { numero: 91, tyyppi: 'H4', nimi: { fi: 'Muut rahoitustuotot' } }, // 91–93
    { numero: 915, tyyppi: 'H5', nimi: { fi: 'Muilta' } }, // 915–93: kattaisi koko 92:n
    { numero: 93, tyyppi: 'H4', nimi: { fi: 'Korkokulut' } }, // 93–
  ]);

  it('syvin H2–H4-otsikko, joka kattaa koko ryhmän', () => {
    expect(alaryhmanOtsikko(kartta, '12')).toBe('Kulkuneuvot');
    expect(alaryhmanOtsikko(kartta, '15')).toBe('Lyhytaikainen omaisuus');
  });

  it('ryhmän alusta alkava mutta kesken loppuva otsikko häviää kattavalle', () => {
    expect(alaryhmanOtsikko(kartta, '11')).toBe('Koneet ja laitteet');
    expect(alaryhmanOtsikko(kartta, '13')).toBe('Pitkäaikainen omaisuus');
  });

  it('ei yläotsikkoa vaativaa H5-otsikkoa ("Muilta"), vaikka se kattaisi ryhmän', () => {
    expect(alaryhmanOtsikko(kartta, '92')).toBe('Muut rahoitustuotot');
  });

  it('ilman kattavaa H2–H4-otsikkoa ylin otsikko, jonka alueelle ryhmän alku osuu', () => {
    expect(alaryhmanOtsikko(kartta, '23')).toBe('Omat varat');
  });

  it('on tyhjä, kun kartassa ei ole otsikoita', () => {
    expect(alaryhmanOtsikko(lataaKartta([{ numero: 1900, tyyppi: 'ARP' }]), '19')).toBe('');
  });
});

describe('tilinEtuliite, tilinRyhmat ja tiliRajauksessa', () => {
  it('etuliitteet ja näytettävä numero', () => {
    expect(tilinEtuliite(29391, 2)).toBe('29');
    expect(tilinEtuliite(5, 2)).toBe('50');
    expect(tilinRyhmat(1910)).toEqual(['1', '19']);
    expect(etuliitteenNumero('1')).toBe('1000');
    expect(etuliitteenNumero('11')).toBe('1100');
  });

  it('järjestää ysilukuina', () => {
    expect([2940, 29391, 2939].sort(vertaaTilinumeroita)).toEqual([2939, 29391, 2940]);
  });

  it('tarkka tili tai etuliite; ilman rajausta kaikki', () => {
    expect(tiliRajauksessa(1910, { tili: 1910 })).toBe(true);
    expect(tiliRajauksessa(19100, { tili: 1910 })).toBe(false);
    expect(tiliRajauksessa(19100, { tiliryhma: '19' })).toBe(true);
    expect(tiliRajauksessa(2000, { tiliryhma: '19' })).toBe(false);
    expect(tiliRajauksessa(2000, {})).toBe(true);
  });
});

describe('ryhmitteleTilit: toistuvien nimien tarkenteet', () => {
  // Synteettinen kartta. Pääryhmät 5 ja 6 sekä 7 ja 8 perivät saman H2-nimen, alaryhmät 40–42
  // saman H3-nimen ja 95–96 saman H4-nimen; 30 toistaa pääryhmänsä nimen.
  const kartta = lataaKartta([
    { numero: 1, tyyppi: 'H1', nimi: { fi: 'Varat' } },
    { numero: 10, tyyppi: 'H2', nimi: { fi: 'Käyttöomaisuus' } },
    { numero: 1000, tyyppi: 'A', nimi: { fi: 'Kalusto' } },
    { numero: 15, tyyppi: 'H2', nimi: { fi: 'Rahoitusomaisuus' } },
    { numero: 1500, tyyppi: 'A', nimi: { fi: 'Myyntisaamiset' } },
    { numero: 2, tyyppi: 'H1', nimi: { fi: 'Pääoma ja velat' } },
    { numero: 3, tyyppi: 'H2', nimi: { fi: 'Myynti' } },
    { numero: 3, tyyppi: 'H3', nimi: { fi: 'Tuotemyynti' } },
    { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Tuotteet' } },
    { numero: 305, tyyppi: 'H3', nimi: { fi: 'Palvelumyynti' } },
    { numero: 3050, tyyppi: 'CL', nimi: { fi: 'Konsultointi' } },
    { numero: 4, tyyppi: 'H2', nimi: { fi: 'Materiaalit' } },
    { numero: 4, tyyppi: 'H3', nimi: { fi: 'Tavaraostot' } },
    { numero: 4, tyyppi: 'H5', nimi: { fi: 'Kotimaiset ostot' } },
    { numero: 4000, tyyppi: 'D', nimi: { fi: 'Ostot kotimaasta' } },
    { numero: 405, tyyppi: 'H5', nimi: { fi: 'Pienhankinnat' } },
    { numero: 4050, tyyppi: 'D', nimi: { fi: 'Tarvikkeet' } },
    { numero: 41, tyyppi: 'H5', nimi: { fi: 'Tuontiostot' } },
    { numero: 4100, tyyppi: 'D', nimi: { fi: 'Ostot ulkomailta' } },
    { numero: 415, tyyppi: 'H5', nimi: { fi: 'Rahtikulut' } },
    { numero: 4150, tyyppi: 'D', nimi: { fi: 'Rahdit' } },
    { numero: 418, tyyppi: 'H5', nimi: { fi: 'Tullimaksut' } },
    { numero: 4180, tyyppi: 'D', nimi: { fi: 'Tullit' } },
    { numero: 42, tyyppi: 'H5', nimi: { fi: 'Ostohyvitykset' } },
    { numero: 4200, tyyppi: 'D', nimi: { fi: 'Saadut hyvitykset' } },
    { numero: 5, tyyppi: 'H2', nimi: { fi: 'Henkilöstömenot' } },
    { numero: 5, tyyppi: 'H3', nimi: { fi: 'Palkat' } },
    { numero: 5000, tyyppi: 'D', nimi: { fi: 'Kuukausipalkat' } },
    { numero: 6, tyyppi: 'H3', nimi: { fi: 'Sivukulut' } },
    { numero: 6100, tyyppi: 'D', nimi: { fi: 'Eläkemaksut' } },
    { numero: 68, tyyppi: 'H3', nimi: { fi: 'Poistot' } },
    { numero: 6800, tyyppi: 'D', nimi: { fi: 'Koneiden poistot' } },
    { numero: 7, tyyppi: 'H2', nimi: { fi: 'Muut kulut' } },
    { numero: 7, tyyppi: 'H3', nimi: { fi: 'Toimitilat' } },
    { numero: 7000, tyyppi: 'D', nimi: { fi: 'Vuokrat' } },
    { numero: 75, tyyppi: 'H3', nimi: { fi: 'Ajoneuvot' } },
    { numero: 7500, tyyppi: 'D', nimi: { fi: 'Polttoaineet' } },
    { numero: 8, tyyppi: 'H3', nimi: { fi: 'Markkinointi' } },
    { numero: 8000, tyyppi: 'D', nimi: { fi: 'Mainonta' } },
    { numero: 83, tyyppi: 'H3', nimi: { fi: 'Edustus' } },
    { numero: 8300, tyyppi: 'D', nimi: { fi: 'Asiakastilaisuudet' } },
    { numero: 86, tyyppi: 'H3', nimi: { fi: 'Hallinto' } },
    { numero: 8600, tyyppi: 'D', nimi: { fi: 'Kirjanpitopalvelut' } },
    { numero: 9, tyyppi: 'H2', nimi: { fi: 'Rahoitus' } },
    { numero: 95, tyyppi: 'H4', nimi: { fi: 'Rahoituskulut' } },
    { numero: 95, tyyppi: 'H5', nimi: { fi: 'Konserniyhtiöiltä' } },
    { numero: 9500, tyyppi: 'D', nimi: { fi: 'Lainojen korot' } },
    { numero: 955, tyyppi: 'H5', nimi: { fi: 'Muille' } },
    { numero: 9590, tyyppi: 'D', nimi: { fi: 'Viivästyskorot' } },
    { numero: 96, tyyppi: 'H5', nimi: { fi: 'Muilta' } },
    { numero: 9600, tyyppi: 'D', nimi: { fi: 'Pankkikulut' } },
    { numero: 9690, tyyppi: 'D', nimi: { fi: 'Muut rahoituskulut' } },
  ]);
  const lehdet = kartta.filter((t) => t.otsikkotaso === 0);
  const ryhmat = ryhmitteleTilit(lehdet, kartta);
  const paa = (e: string) => ryhmat.find((r) => r.etuliite === e);
  const ala = (e: string) => paa(e[0] ?? '')?.alaryhmat.find((a) => a.etuliite === e);
  const otsikko = (r: { nimi: string; tarkenne: string } | undefined) =>
    r && (r.tarkenne ? `${r.nimi} (${r.tarkenne})` : r.nimi);

  it('pääryhmät erottuvat sisältönsä H3-otsikoista', () => {
    expect(otsikko(paa('5'))).toBe('Henkilöstömenot (palkat)');
    expect(otsikko(paa('6'))).toBe('Henkilöstömenot (sivukulut; poistot)');
    expect(otsikko(paa('7'))).toBe('Muut kulut (toimitilat; ajoneuvot)');
  });

  it('tarkenteessa enintään kaksi osaa, loput "…"', () => {
    expect(otsikko(paa('8'))).toBe('Muut kulut (markkinointi; edustus…)');
  });

  it('alaryhmät erottuvat H5-otsikoista', () => {
    expect(otsikko(ala('40'))).toBe('Tavaraostot (kotimaiset ostot; pienhankinnat)');
    expect(otsikko(ala('41'))).toBe('Tavaraostot (tuontiostot; rahtikulut…)');
    expect(otsikko(ala('42'))).toBe('Tavaraostot (ostohyvitykset)');
  });

  it('pääryhmän nimen toistava alaryhmä saa tarkenteen', () => {
    expect(otsikko(paa('3'))).toBe('Myynti');
    expect(paa('3')?.alaryhmat.map((a) => a.etuliite)).toEqual(['30']);
    expect(otsikko(ala('30'))).toBe('Myynti (tuotemyynti; palvelumyynti)');
  });

  it('pelkkä "Muille"/"Muilta"-otsikko ei kelpaa: tarkenne ensimmäisestä ja viimeisestä tilistä', () => {
    expect(otsikko(ala('95'))).toBe('Rahoituskulut (lainojen korot … viivästyskorot)');
    expect(otsikko(ala('96'))).toBe('Rahoituskulut (pankkikulut … muut rahoituskulut)');
  });

  it('ainutkertainen nimi ei saa tarkennetta, mutta sisältö on vihjettä varten', () => {
    expect(paa('1')?.nimi).toBe('Varat');
    expect(paa('1')?.tarkenne).toBe('');
    expect(paa('1')?.sisalto).toEqual(['Käyttöomaisuus', 'Rahoitusomaisuus']);
  });

  it('nimi ei vaihdu, vaikka haku jättäisi toistuvan ryhmän pois', () => {
    const vainVitoset = ryhmitteleTilit(
      lehdet.filter((t) => String(t.numero).startsWith('5')),
      kartta,
    );
    expect(vainVitoset.map((r) => r.etuliite)).toEqual(['5']);
    expect(vainVitoset[0]?.tarkenne).toBe('palkat');
  });
});

describe('Pennin oma tilikartta', () => {
  const kartta = lataaKartta(oletusTilit as TiliData[]);
  const ryhmat = ryhmitteleTilit(
    kartta.filter((t) => t.otsikkotaso === 0),
    kartta,
  );

  it('pääryhmät 1–9 järjestyksessä, kaikilla nimi', () => {
    expect(ryhmat.map((r) => r.etuliite)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    for (const r of ryhmat) expect(r.nimi).not.toBe('');
  });

  it('alaryhmän 19 nimi on kartan oma H2-otsikko', () => {
    expect(alaryhmanOtsikko(kartta, '19')).toBe('Rahat ja pankkisaamiset');
  });
});
