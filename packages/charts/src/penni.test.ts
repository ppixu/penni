import { existsSync, readFileSync } from 'node:fs';
// The engine's own chart reader and report parser/renderer, not re-implementations.
import {
  Luonne,
  type RaporttiMaaritys,
  type TiliData,
  jasennaKaava,
  lataaKartta,
  onko,
  tilitAlueille,
  tilityypit,
  tulkitseRaportti,
  tyyppiKoodilla,
  veroTyyppi,
} from '@penni/engine';
import { describe, expect, it } from 'vitest';
import asetuksetJson from '../../../charts/penni/asetukset.json' with { type: 'json' };
import perustilitJson from '../../../charts/penni/perustilit.json' with { type: 'json' };
import raportitJson from '../../../charts/penni/raportit.json' with { type: 'json' };
import tilitJson from '../../../charts/penni/tilit.json' with { type: 'json' };

/**
 * Acceptance checks for Penni's own chart of accounts (docs/design/oma-tilikartta.md
 * §Acceptance checks). Numbers below come from the chart itself; nothing here encodes a
 * hand-kept list of accounts.
 */

const rivit = tilitJson as unknown as TiliData[];
const kartta = lataaKartta(rivit);
const tilit = kartta.filter((t) => t.otsikkotaso === 0);
const otsikot = kartta.filter((t) => t.otsikkotaso > 0);
const tiliNumerolla = new Map(tilit.map((t) => [t.numero, t]));
const asetukset = asetuksetJson as unknown as Record<string, unknown>;
const raportit = raportitJson as unknown as Record<string, RaporttiMaaritys>;
const perustilit = perustilitJson as unknown as {
  pienyrittaja: number[];
  suosikit: Record<string, number[]>;
};

const TYYPPIKOODIT = new Set(tilityypit().map((t) => t.koodi));
const MUODOT = ['tmi', 'oy', 'ay', 'ky', 'osk'];
/** Balance-sheet accounts are those whose number sorts below '3' (engine saldot.ts). */
const onTaseTili = (numero: number): boolean => String(numero) < '3';
const henkilostoKulu = (numero: number): boolean => numero >= 5000 && numero <= 6499;

describe('1. tiedostot ja rivien muoto', () => {
  it('kaikki tiedostot jäsentyvät', () => {
    expect(Array.isArray(rivit)).toBe(true);
    expect(typeof raportit).toBe('object');
    expect(typeof asetukset).toBe('object');
    expect(typeof perustilit).toBe('object');
  });

  it('jokaisella rivillä on numero, tyyppi ja suomenkielinen nimi', () => {
    for (const r of rivit) {
      expect(typeof r.numero, JSON.stringify(r)).toBe('number');
      expect(typeof r.tyyppi, JSON.stringify(r)).toBe('string');
      const nimi = r.nimi as Record<string, unknown> | undefined;
      expect(typeof nimi?.fi === 'string' && nimi.fi.trim() !== '', JSON.stringify(r)).toBe(true);
    }
  });

  it('jokainen tyyppikoodi on luonne.ts:n taulukossa (tai otsikko H1–H9)', () => {
    for (const r of rivit) {
      const koodi = r.tyyppi as string;
      if (koodi.startsWith('H')) expect(koodi, String(r.numero)).toMatch(/^H[1-9]$/);
      else expect(TYYPPIKOODIT.has(koodi), `${r.numero} ${koodi}`).toBe(true);
    }
  });

  it('tilien määrä on spesifikaation haarukassa (150–300)', () => {
    expect(tilit.length).toBeGreaterThanOrEqual(150);
    expect(tilit.length).toBeLessThanOrEqual(300);
  });

  it('tilinumerot ovat nelinumeroisia ja valinnaiset kentät kelvollisia', () => {
    for (const t of tilit) {
      const d = t.data;
      expect(t.numero, String(t.numero)).toBeGreaterThanOrEqual(1000);
      expect(t.numero, String(t.numero)).toBeLessThanOrEqual(9999);
      const laajuus = d.laajuus as number;
      expect(Number.isInteger(laajuus) && laajuus >= 1 && laajuus <= 6, String(t.numero)).toBe(
        true,
      );
      if (d.muodot !== undefined) {
        expect(Array.isArray(d.muodot), String(t.numero)).toBe(true);
        for (const m of d.muodot as string[]) expect(MUODOT, String(t.numero)).toContain(m);
      }
      if (d.ohje !== undefined) {
        // TiliEditori lukee ohjeen merkkijonona.
        expect(typeof d.ohje, String(t.numero)).toBe('string');
      }
      if (d.erittely !== undefined) expect([0, 1, 2, 3], String(t.numero)).toContain(d.erittely);
    }
  });
});

describe('2. yksilölliset numerot ja puujärjestys', () => {
  it('tilinumerot ovat yksilöllisiä', () => {
    const numerot = tilit.map((t) => t.numero);
    expect(new Set(numerot).size).toBe(numerot.length);
  });

  it('otsikko ja taso ovat yksilöllisiä', () => {
    const avaimet = otsikot.map((o) => `${o.numero}/${o.otsikkotaso}`);
    expect(new Set(avaimet).size).toBe(avaimet.length);
  });

  it('jokainen tili on syvimmän etuliitteeltään sopivan otsikon alla', () => {
    /** Deepest heading (longest prefix, then deepest level) whose number prefixes `numero`. */
    const syvinOtsikko = (numero: string) =>
      otsikot
        .filter((o) => numero.startsWith(String(o.numero)) && String(o.numero) !== numero)
        .sort(
          (a, b) =>
            String(b.numero).length - String(a.numero).length || b.otsikkotaso - a.otsikkotaso,
        )[0];

    const pino: (typeof otsikot)[number][] = [];
    for (const rivi of kartta) {
      if (rivi.otsikkotaso > 0) {
        const taso = rivi.otsikkotaso;
        // A level-n heading needs an open level-(n-1) parent that prefixes it.
        expect(pino.length >= taso - 1, `otsikko ${rivi.numero}`).toBe(true);
        pino.length = taso - 1;
        const vanhempi = pino[taso - 2];
        if (vanhempi) {
          expect(String(rivi.numero).startsWith(String(vanhempi.numero)), `${rivi.numero}`).toBe(
            true,
          );
        }
        pino.push(rivi);
        continue;
      }
      const nykyinen = pino[pino.length - 1];
      const odotettu = syvinOtsikko(String(rivi.numero));
      expect(odotettu, `tilille ${rivi.numero} ei löydy otsikkoa`).toBeDefined();
      expect(
        nykyinen && `${nykyinen.numero}/${nykyinen.otsikkotaso}`,
        `tili ${rivi.numero} on väärän otsikon alla`,
      ).toBe(odotettu && `${odotettu.numero}/${odotettu.otsikkotaso}`);
    }
  });
});

/** Settings role → allowed type codes (spec §Roles). */
const ROOLIT: Record<string, string[]> = {
  LaskuTilit: ['ARP'],
  LaskuSaatavatili: ['AO'],
  LaskuKateistili: ['ARK'],
  LaskuKorttitili: ['AS'],
  LaskuEnnakkosaatavat: ['AS'],
  LaskuEnnakkotili: ['BS'],
  LaskuEnnakkoALV: ['BS'],
  LaskuMaksumuistutustili: ['C'],
  LaskuViivastyskorkotili: ['C'],
  OletusMyyntitili: ['CL'],
  OletusMenotili: ['D'],
  Ostovelkatili: ['BO'],
  AlvVelkatili: ['BL'],
  AlvMaksettava: ['BV', 'BS'],
  AlvPalautettava: ['AV', 'AS'],
  AlvHuojennusTili: ['CZ'],
  VeroOmaverotili: ['BV'],
  Yleverotili: ['DZ'],
  Tuloveroennakkotili: ['DVE', 'D'],
  Tuloverojaksotustili: ['D'],
  Tuloverosiirtovelat: ['BJ'],
  Tuloverosiirtosaamiset: ['AJ'],
  PankkiPalvelumaksutili: ['D'],
  PankkiSaapuvakorko: ['C'],
  PankkiMaksettavakorko: ['D'],
  TiliotePankkikorttitili: ['BS'],
  'Yksityistilit/Peruspaaoma': ['B'],
};

/** Payroll code → allowed type codes, and whether it must be a personnel cost (5000–6499). */
const PALKKAKOODIT: Record<string, { tyypit: string[]; henkilosto?: boolean }> = {
  PA: { tyypit: ['D'], henkilosto: true },
  LK: { tyypit: ['D'], henkilosto: true },
  LU: { tyypit: ['D'], henkilosto: true },
  LV: { tyypit: ['D'], henkilosto: true },
  KM: { tyypit: ['D'] },
  PR: { tyypit: ['D'] },
  AT: { tyypit: ['D'] },
  EP: { tyypit: ['BV'] },
  SB: { tyypit: ['BV'] },
  SV: { tyypit: ['D'], henkilosto: true },
  EL: { tyypit: ['D'], henkilosto: true },
  TV: { tyypit: ['D'], henkilosto: true },
  TL: { tyypit: ['BS'] },
  TT: { tyypit: ['BS'] },
};

function roolinTili(arvo: unknown) {
  const numero = Number(arvo);
  return tiliNumerolla.get(numero);
}

describe('3. roolit ja poistotilit', () => {
  for (const [avain, tyypit] of Object.entries(ROOLIT)) {
    it(`${avain} osoittaa ${tyypit.join('/')}-tiliin`, () => {
      const tili = roolinTili(asetukset[avain]);
      expect(tili, `${avain} = ${String(asetukset[avain])}`).toBeDefined();
      expect(tyypit).toContain(tili?.tyyppiKoodi);
    });
  }

  it('oletusmyynti- ja menotili ovat 25,5 %:n kotimaan tilejä', () => {
    const myynti = roolinTili(asetukset.OletusMyyntitili);
    expect([myynti?.data.alvlaji, myynti?.data.alvprosentti]).toEqual([11, 25.5]);
    const meno = roolinTili(asetukset.OletusMenotili);
    expect([meno?.data.alvlaji, meno?.data.alvprosentti]).toEqual([21, 25.5]);
  });

  it('peruspääoma kuuluu vain toiminimelle', () => {
    expect(roolinTili(asetukset['Yksityistilit/Peruspaaoma'])?.data.muodot).toEqual(['tmi']);
  });

  it('laskutuksen moottorin lukemat asetukset ovat mukana', () => {
    // laskuasetukset.ts (LaskuPeruskorko) ja seuraavaLaskunumero.ts (LaskuSeuraavaId).
    expect(asetukset.LaskuPeruskorko).toBe(0);
    expect(asetukset.LaskuSeuraavaId).toBe(1);
  });

  it('pankkikorttiselvittely on oletuksena pois päältä', () => {
    expect(asetukset.TiliotePankkikorttitiliKaytossa).toBe(false);
  });

  it('palkkatilit osoittavat oikean lajin tileihin', () => {
    const palkkatilit = asetukset.palkkatilit as Record<string, unknown>;
    expect(Object.keys(palkkatilit).sort()).toEqual(Object.keys(PALKKAKOODIT).sort());
    expect(palkkatilit.MP).toBeUndefined();
    for (const [koodi, { tyypit, henkilosto }] of Object.entries(PALKKAKOODIT)) {
      // @penni/palkat hyväksyy vain numeroarvot (onTilinumero).
      expect(typeof palkkatilit[koodi], koodi).toBe('number');
      const tili = roolinTili(palkkatilit[koodi]);
      expect(tili, koodi).toBeDefined();
      expect(tyypit, koodi).toContain(tili?.tyyppiKoodi);
      if (henkilosto) expect(henkilostoKulu(tili?.numero ?? 0), koodi).toBe(true);
    }
  });

  it('toiminimen yksityistilit ja YEL on rajattu toiminimelle', () => {
    const tmiYksityis = tilit.filter(
      (t) => t.tyyppiKoodi === 'BY' && (t.data.muodot as string[] | undefined)?.includes('tmi'),
    );
    expect(tmiYksityis.length).toBeGreaterThanOrEqual(3);
    for (const t of tmiYksityis) expect(t.data.muodot, String(t.numero)).toEqual(['tmi']);
    const yel = tilit.filter((t) => t.nimi.fi?.startsWith('YEL'));
    expect(yel).toHaveLength(1);
    expect(yel[0]?.data.muodot).toEqual(['tmi']);
    expect(henkilostoKulu(yel[0]?.numero ?? 0)).toBe(true);
  });

  it('jokainen poistotili osoittaa DP-tiliin', () => {
    const poistettavat = tilit.filter((t) => t.data.poistotili !== undefined);
    expect(poistettavat.length).toBeGreaterThan(0);
    for (const t of poistettavat) {
      expect(roolinTili(t.data.poistotili)?.tyyppiKoodi, String(t.numero)).toBe('DP');
    }
  });

  it('poistokelpoisilla tileillä on poistotili ja EVL:n mukainen oletus', () => {
    for (const t of tilit) {
      if (t.tyyppiKoodi === 'APT') {
        expect(t.data.poistotili, String(t.numero)).toBeDefined();
        const kk = t.data.tasaerapoisto as number;
        expect(Number.isInteger(kk) && kk > 0 && kk <= 120, String(t.numero)).toBe(true);
      }
      if (t.tyyppiKoodi === 'APM') {
        expect(t.data.poistotili, String(t.numero)).toBeDefined();
        // EVL 30 § (25 %) and 34 § (20 / 7 / 4 %).
        expect([4, 7, 20, 25], String(t.numero)).toContain(t.data.menojaannospoisto);
      }
    }
  });
});

describe('ALV-oletukset (2026)', () => {
  const KANNAT = [25.5, 13.5, 10];

  it('alvlaji on tunnettu koodi ja prosentti voimassa oleva kanta', () => {
    for (const t of tilit) {
      if (t.data.alvlaji === undefined) continue;
      const koodi = t.data.alvlaji as number;
      expect(koodi === 0 || veroTyyppi(koodi) !== undefined, `${t.numero}: ${koodi}`).toBe(true);
      const tyyppi = veroTyyppi(koodi);
      const p = t.data.alvprosentti;
      if (koodi === 0 || tyyppi?.nollalaji) expect(p, String(t.numero)).toBe(0);
      else expect(KANNAT, String(t.numero)).toContain(p);
    }
  });

  it('myyntikoodit ovat tulotileillä ja ostokoodit menotileillä', () => {
    for (const t of tilit) {
      const koodi = t.data.alvlaji as number | undefined;
      if (!koodi) continue;
      const puoli = veroTyyppi(koodi)?.puoli;
      if (puoli === 'myynti') expect(onko(t.luonne, Luonne.TULO), String(t.numero)).toBe(true);
      if (puoli === 'osto') expect(onko(t.luonne, Luonne.MENO), String(t.numero)).toBe(true);
    }
  });

  it('käännetyn verovelvollisuuden ostot lasketaan yleisellä kannalla', () => {
    const kaanteiset = tilit.filter((t) => veroTyyppi(t.data.alvlaji as number)?.kaanteinen);
    const koodit = new Set(kaanteiset.map((t) => t.data.alvlaji));
    // EU-tavarat 24, EU-palvelut 25, rakentaminen 26, palvelut EU:n ulkopuolelta 29.
    expect([...koodit].sort()).toEqual([24, 25, 26, 29]);
    for (const t of kaanteiset) expect(t.data.alvprosentti, String(t.numero)).toBe(25.5);
  });

  it('jokaiselle kannalle ja EU-myynnille on myyntitili', () => {
    const myynti = (koodi: number, p: number) =>
      tilit.some((t) => t.data.alvlaji === koodi && t.data.alvprosentti === p);
    for (const p of KANNAT) expect(myynti(11, p), `myynti ${p} %`).toBe(true);
    for (const koodi of [14, 15, 16, 19]) expect(myynti(koodi, 0), `koodi ${koodi}`).toBe(true);
  });
});

describe('4. uniikit tyypit', () => {
  it('uniikki-tyyppiä on enintään yksi', () => {
    const maarat = new Map<string, number>();
    for (const t of tilit) maarat.set(t.tyyppiKoodi, (maarat.get(t.tyyppiKoodi) ?? 0) + 1);
    for (const [koodi, n] of maarat) {
      if (tyyppiKoodilla(koodi).uniikki) expect(n, koodi).toBe(1);
    }
  });

  it('kaudentulos- ja edellisten kausien tulostilit ovat olemassa', () => {
    expect(tilit.filter((t) => t.tyyppiKoodi === 'T')).toHaveLength(1);
    expect(tilit.filter((t) => t.tyyppiKoodi === 'BE')).toHaveLength(1);
  });
});

const RAPORTIT = [
  'tulos/yleinen',
  'tulos/pienbrutto',
  'tulos/mikrobrutto',
  'tase/yleinen',
  'tase/PMA',
];

/** Sum and header rows are not counted in the coverage check; every other formula row is. */
function onSummarivi(L: string): boolean {
  const f = jasennaKaava(L);
  return L === '' || f.otsikko || !f.laskeSummaan || f.lisaaValisumma;
}

describe('5. raporttikaavat kattavat jokaisen tilin kerran', () => {
  it('kaikki vaaditut raportit ovat olemassa', () => {
    expect(Object.keys(raportit).sort()).toEqual([...RAPORTIT].sort());
  });

  for (const nimi of RAPORTIT) {
    describe(nimi, () => {
      const maaritys = (raportitJson as unknown as Record<string, RaporttiMaaritys>)[nimi];
      const tase = nimi.startsWith('tase');
      const alue = tilit.filter((t) => onTaseTili(t.numero) === tase);
      const numerot = alue.map((t) => String(t.numero)).sort();
      const luonteet = new Map(tilit.map((t) => [t.numero, t.luonne]));

      it('jokainen tili osuu täsmälleen yhteen ei-summariviin', () => {
        const osumat = new Map<number, string[]>();
        for (const rivi of maaritys?.rivit ?? []) {
          const L = typeof rivi.L === 'string' ? rivi.L : '';
          if (onSummarivi(L)) continue;
          const f = jasennaKaava(L);
          for (const numero of tilitAlueille(f.alueet, numerot)) {
            const l = luonteet.get(numero) ?? 0;
            if (f.vainTulot && !onko(l, Luonne.TULO)) continue;
            if (f.vainMenot && !onko(l, Luonne.MENO)) continue;
            osumat.set(numero, [...(osumat.get(numero) ?? []), `${L} ${String(rivi.fi)}`]);
          }
        }
        for (const t of alue) {
          expect(osumat.get(t.numero) ?? [], `tili ${t.numero}`).toHaveLength(1);
        }
      });

      it('rivien kaavat eivät osu toisen laskelman tileihin', () => {
        const muut = tilit
          .filter((t) => onTaseTili(t.numero) !== tase)
          .map((t) => String(t.numero));
        for (const rivi of maaritys?.rivit ?? []) {
          const L = typeof rivi.L === 'string' ? rivi.L : '';
          expect(tilitAlueille(jasennaKaava(L).alueet, muut), L).toEqual([]);
        }
      });

      it('loppusumma on kaikkien tilien summa', () => {
        // Distinct non-zero balance per account, both signs.
        const saldot = new Map<number, number>(
          alue.map((t, i) => [t.numero, (i % 2 === 0 ? 1 : -1) * (t.numero + i * 7)]),
        );
        const summa = (ehto: (n: number) => boolean) =>
          [...saldot].filter(([n]) => ehto(n)).reduce((s, [, v]) => s + v, 0);
        const tulos = tulkitseRaportti(
          maaritys as RaporttiMaaritys,
          saldot as unknown as Parameters<typeof tulkitseRaportti>[1],
          kartta,
          'fi',
          { kaikkiRivit: true },
        );
        if (tase) {
          const rivi = (L: string) => {
            const i = maaritys?.rivit.findIndex((r) => r.L === L) ?? -1;
            expect(i, `rivi ${L}`).toBeGreaterThanOrEqual(0);
            return tulos.find((r) => r.kaavarivi === i)?.arvo;
          };
          expect(rivi('1==')).toBe(summa((n) => String(n).startsWith('1')));
          expect(rivi('2==')).toBe(summa((n) => String(n).startsWith('2')));
        } else {
          const viimeinen = tulos[tulos.length - 1];
          expect(viimeinen?.teksti).toBe('TILIKAUDEN VOITTO (TAPPIO)');
          expect(viimeinen?.arvo).toBe(summa(() => true));
        }
      });

      it.skipIf(tase)('tilikauden tulos näkyy, vaikka alemmat ryhmät ovat tyhjiä', () => {
        // Only sales and purchases: every subtotal below the operating result repeats it and is
        // suppressed, but the period result must still be the last row.
        const saldot = new Map<number, number>([
          [Number(asetukset.OletusMyyntitili), 30000],
          [Number(asetukset.OletusMenotili), -12000],
        ]);
        const tulos = tulkitseRaportti(
          maaritys as RaporttiMaaritys,
          saldot as unknown as Parameters<typeof tulkitseRaportti>[1],
          kartta,
          'fi',
        );
        const viimeinen = tulos.filter((r) => !r.tyhja).at(-1);
        expect(viimeinen?.teksti).toBe('TILIKAUDEN VOITTO (TAPPIO)');
        expect(viimeinen?.arvo).toBe(18000);
      });
    });
  }
});

const LIITE_I = [
  'LIIKEVAIHTO',
  'Valmiiden ja keskeneräisten tuotteiden varastojen muutos',
  'Valmistus omaan käyttöön',
  'Liiketoiminnan muut tuotot',
  'Materiaalit ja palvelut',
  'Aineet, tarvikkeet ja tavarat',
  'Ostot tilikauden aikana',
  'Varastojen muutos',
  'Ulkopuoliset palvelut',
  'Henkilöstökulut',
  'Palkat ja palkkiot',
  'Henkilösivukulut',
  'Eläkekulut',
  'Muut henkilösivukulut',
  'Poistot ja arvonalentumiset',
  'Suunnitelman mukaiset poistot',
  'Arvonalentumiset pysyvien vastaavien hyödykkeistä',
  'Vaihtuvien vastaavien poikkeukselliset arvonalentumiset',
  'Liiketoiminnan muut kulut',
  'LIIKEVOITTO (-TAPPIO)',
  'Rahoitustuotot ja -kulut',
  'Tuotot osuuksista saman konsernin yrityksissä',
  'Tuotot osuuksista omistusyhteysyrityksissä',
  'Tuotot muista pysyvien vastaavien sijoituksista',
  'Muut korko- ja rahoitustuotot',
  'Arvonalentumiset pysyvien vastaavien sijoituksista',
  'Arvonalentumiset vaihtuvien vastaavien rahoitusarvopapereista',
  'Korkokulut ja muut rahoituskulut',
  'VOITTO (TAPPIO) ENNEN TILINPÄÄTÖSSIIRTOJA JA VEROJA',
  'Tilinpäätössiirrot',
  'Poistoeron muutos',
  'Verotusperusteisten varausten muutos',
  'Konserniavustus',
  'Tuloverot',
  'Muut välittömät verot',
  'TILIKAUDEN VOITTO (TAPPIO)',
];

const SAAMISET = [
  'Myyntisaamiset',
  'Saamiset saman konsernin yrityksiltä',
  'Saamiset omistusyhteysyrityksiltä',
  'Lainasaamiset',
  'Muut saamiset',
  'Maksamattomat osakkeet/osuudet',
  'Siirtosaamiset',
];
const VELAT = [
  'Joukkovelkakirjalainat',
  'Vaihtovelkakirjalainat',
  'Lainat rahoituslaitoksilta',
  'Takaisinlainat työeläkevakuutuslaitoksilta',
  'Saadut ennakot',
  'Ostovelat',
  'Rahoitusvekselit',
  'Velat saman konsernin yrityksille',
  'Velat omistusyhteysyrityksille',
  'Muut velat',
  'Siirtovelat',
];
const LIITE_V = [
  'VASTAAVAA',
  'PYSYVÄT VASTAAVAT',
  'Aineettomat hyödykkeet',
  'Kehittämismenot',
  'Aineettomat oikeudet',
  'Liikearvo',
  'Muut aineettomat hyödykkeet',
  'Ennakkomaksut',
  'Aineelliset hyödykkeet',
  'Maa- ja vesialueet',
  'Rakennukset ja rakennelmat',
  'Koneet ja kalusto',
  'Muut aineelliset hyödykkeet',
  'Ennakkomaksut ja keskeneräiset hankinnat',
  'Sijoitukset',
  'Osuudet saman konsernin yrityksissä',
  'Saamiset saman konsernin yrityksiltä',
  'Osuudet omistusyhteysyrityksissä',
  'Saamiset omistusyhteysyrityksiltä',
  'Muut osakkeet ja osuudet',
  'Muut saamiset',
  'VAIHTUVAT VASTAAVAT',
  'Vaihto-omaisuus',
  'Aineet ja tarvikkeet',
  'Keskeneräiset tuotteet',
  'Valmiit tuotteet/tavarat',
  'Muu vaihto-omaisuus',
  'Ennakkomaksut',
  'Saamiset',
  // erikseen pitkäaikaiset ja lyhytaikaiset
  'Pitkäaikaiset saamiset',
  ...SAAMISET,
  'Lyhytaikaiset saamiset',
  ...SAAMISET,
  'Rahoitusarvopaperit',
  'Osuudet saman konsernin yrityksissä',
  'Muut osakkeet ja osuudet',
  'Muut arvopaperit',
  'Rahat ja pankkisaamiset',
  'VASTATTAVAA',
  'OMA PÄÄOMA',
  'Osake-, osuus- tai muu vastaava pääoma',
  'Ylikurssirahasto',
  'Arvonkorotusrahasto',
  'Muut rahastot',
  'Sijoitetun vapaan oman pääoman rahasto',
  'Vararahasto',
  'Yhtiöjärjestyksen tai sääntöjen mukaiset rahastot',
  'Käyvän arvon rahasto',
  'Muut rahastot',
  'Edellisten tilikausien voitto (tappio)',
  'Tilikauden voitto (tappio)',
  'TILINPÄÄTÖSSIIRTOJEN KERTYMÄ',
  'Poistoero',
  'Verotusperusteiset varaukset',
  'PAKOLLISET VARAUKSET',
  'Eläkevaraukset',
  'Verovaraukset',
  'Muut pakolliset varaukset',
  'VIERAS PÄÄOMA',
  'Pitkäaikainen vieras pääoma',
  ...VELAT,
  'Lyhytaikainen vieras pääoma',
  ...VELAT,
];

/** Every expected label appears, in order, among the layout's row labels. */
function puuttuvatJarjestyksessa(nimi: string, odotetut: string[]): string[] {
  const tekstit = (raportit[nimi]?.rivit ?? []).map((r) => String(r.fi));
  const puuttuvat: string[] = [];
  let i = 0;
  for (const o of odotetut) {
    const j = tekstit.indexOf(o, i);
    if (j < 0) puuttuvat.push(o);
    else i = j + 1;
  }
  return puuttuvat;
}

describe('6. lakisääteiset erät', () => {
  it('tulos/yleinen sisältää liitteen I kaikki erät järjestyksessä', () => {
    expect(puuttuvatJarjestyksessa('tulos/yleinen', LIITE_I)).toEqual([]);
  });

  it('tase/yleinen sisältää liitteen V kaikki erät järjestyksessä', () => {
    expect(puuttuvatJarjestyksessa('tase/yleinen', LIITE_V)).toEqual([]);
  });

  it('pien- ja mikrokaavoissa kohdat 1–5 on yhdistetty bruttotulokseksi', () => {
    for (const nimi of ['tulos/pienbrutto', 'tulos/mikrobrutto']) {
      const tekstit = (raportit[nimi]?.rivit ?? []).map((r) => String(r.fi));
      expect(tekstit[0], nimi).toBe('Bruttotulos');
      expect(tekstit, nimi).not.toContain('LIIKEVAIHTO');
    }
    expect(
      puuttuvatJarjestyksessa('tulos/pienbrutto', ['Bruttotulos', ...LIITE_I.slice(9)]),
    ).toEqual([]);
  });

  it('mikroyrityksen tase noudattaa 3 luvun 2 §:ää', () => {
    expect(
      puuttuvatJarjestyksessa('tase/PMA', [
        'PYSYVÄT VASTAAVAT',
        'Aineettomat hyödykkeet',
        'Aineelliset hyödykkeet',
        'Sijoitukset',
        'VAIHTUVAT VASTAAVAT',
        'Vaihto-omaisuus',
        'Saamiset',
        'Rahoitusarvopaperit',
        'Rahat ja pankkisaamiset',
        'OMA PÄÄOMA',
        'Edellisten tilikausien voitto (tappio)',
        'Tilikauden voitto (tappio)',
        'TILINPÄÄTÖSSIIRTOJEN KERTYMÄ',
        'PAKOLLISET VARAUKSET',
        'VIERAS PÄÄOMA',
        'Lyhytaikainen vieras pääoma',
      ]),
    ).toEqual([]);
  });

  it('jokaiseen lakisääteiseen erään rullautuu vähintään yksi tili', () => {
    const numerot = tilit.map((t) => String(t.numero)).sort();
    for (const nimi of ['tulos/yleinen', 'tase/yleinen']) {
      const tyhjat = (raportit[nimi]?.rivit ?? [])
        .filter((r) => {
          const L = typeof r.L === 'string' ? r.L : '';
          return L !== '' && !onSummarivi(L);
        })
        // Within "erikseen pitkäaikaiset" one maturity block per item is enough.
        .filter((r) => tilitAlueille(jasennaKaava(String(r.L)).alueet, numerot).length === 0)
        .map((r) => String(r.fi));
      const puuttuvat = tyhjat.filter((teksti) => {
        // Same label elsewhere in the layout (the other maturity block) with accounts?
        return !(raportit[nimi]?.rivit ?? []).some(
          (r) =>
            r.fi === teksti &&
            !onSummarivi(String(r.L)) &&
            tilitAlueille(jasennaKaava(String(r.L)).alueet, numerot).length > 0,
        );
      });
      expect(puuttuvat, nimi).toEqual([]);
    }
  });
});

describe('7. perustilit', () => {
  it('pienyrittäjän joukossa on 40–60 tiliä', () => {
    expect(perustilit.pienyrittaja.length).toBeGreaterThanOrEqual(40);
    expect(perustilit.pienyrittaja.length).toBeLessThanOrEqual(60);
    expect(new Set(perustilit.pienyrittaja).size).toBe(perustilit.pienyrittaja.length);
  });

  it('suosikeissa on vaaditut ryhmät', () => {
    expect(Object.keys(perustilit.suosikit).sort()).toEqual(
      ['alv', 'toiminimi', 'yhteiset', 'yhtio'].sort(),
    );
    const alv = (perustilit.suosikit.alv ?? []).map((n) => tiliNumerolla.get(n)?.tyyppiKoodi);
    expect(alv.sort()).toEqual(['AL', 'BL']);
    expect(perustilit.suosikit.yhtio).toEqual([Number(asetukset.VeroOmaverotili)]);
  });

  it('kaikki numerot ovat olemassa olevia tilejä (ei otsikoita)', () => {
    const kaikki = [...perustilit.pienyrittaja, ...Object.values(perustilit.suosikit).flat()];
    for (const n of kaikki) expect(tiliNumerolla.has(n), String(n)).toBe(true);
  });
});

describe('8. lähteet', () => {
  const polku = new URL('../../../charts/penni/LAHTEET.md', import.meta.url);

  it('LAHTEET.md on olemassa ja nimeää julkiset lähteet', () => {
    expect(existsSync(polku)).toBe(true);
    const teksti = readFileSync(polku, 'utf8');
    for (const lahde of ['1753/2015', '1336/1997', '360/1968', '1501/1993', 'vero.fi']) {
      expect(teksti, lahde).toContain(lahde);
    }
  });
});
