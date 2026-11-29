import { type Cents, Euro } from '@penni/euro';
import { Luonne, onko } from '../accounts/luonne.js';
import type { Tili } from '../accounts/tili.js';
import { kohdennusSuodatin } from '../kohdennukset/kohdennus.js';
import type { IsoDate } from '../vouchers/types.js';
import { jasennaKaava, tilitAlueille } from './raporttiKaava.js';
import { haeSaldot } from './saldot.js';
import { type ResourceEnv, ResourceError, type Storage } from './storage.js';

/** One report-row definition (the JSON blob shape: L formula + S/V/M + language-keyed labels). */
export type RaporttiRiviMaaritys = Record<string, unknown>;

export interface RaporttiMaaritys {
  nimi?: Record<string, string>;
  muoto?: Record<string, string>;
  rivit: RaporttiRiviMaaritys[];
}

/**
 * One rendered output row. `arvo` is null for header/title rows; `tyhja` marks a blank spacer.
 * `tili` is set only on per-account detail rows (erittelyrivi, teksti "4000 Ostot").
 * `kaavarivi` is the 0-based index of the layout row (`maaritys.rivit`) that produced the row;
 * erittelyrivit carry their parent formula row's index. Rows are dropped per period when empty,
 * so this is the stable key for aligning several renderings of one layout (kuukausiraportti).
 */
export interface RaporttiRivi {
  teksti: string;
  sisennys: number;
  lihava: boolean;
  arvo: Cents | null;
  tyhja?: boolean;
  tili?: number;
  kaavarivi?: number;
  /**
   * Vain `kaikkiRivit`-tilassa: rivin laji, jonka perusteella kuukausittainen raportti soveltaa
   * Kitsaksen näyttösääntöjä yhdistetylle riville. 'otsikko' = pelkkä otsikkorivi (tyhjä L),
   * 'valisumma' = '='-rivi, 'ohitettava' = rivin tileillä ei ole saldoa eikä S/H pakota riviä
   * näkyviin (tavallisessa tilassa rivi jätettäisiin pois).
   */
  kaavaLaji?: 'otsikko' | 'valisumma' | 'ohitettava';
}

export interface TulkintaValinnat {
  /** Tilikohtaiset erittelyt '*'-riveille (Kitsas: RaporttiValinnat::TulostaErittely). */
  erittelyt?: boolean;
  /**
   * Kaikki kaavarivit mukaan arvoineen: ei tyhjän rivin eikä peräkkäisen välisumman ohitusta, vaan
   * rivit merkitään `kaavaLaji`lla. Kuukausittainen raportti päättää näkyvyyden vasta kaikkien
   * kuukausien yli (Kitsas laatii kaavan kerran kaikille sarakkeille, laatijankuukausiraportti.cpp).
   * Oletus pois.
   */
  kaikkiRivit?: boolean;
}

export function tulkitseRaportti(
  maaritys: RaporttiMaaritys,
  saldot: ReadonlyMap<number, Cents>,
  chart: readonly Tili[],
  kieli = 'fi',
  valinnat: TulkintaValinnat = {},
): RaporttiRivi[] {
  const tilinumerot = Array.from(saldot.keys(), String).sort();
  const lehtitilit = new Map<number, Tili>();
  for (const tili of chart) {
    if (tili.otsikkotaso === 0) lehtitilit.set(tili.numero, tili);
  }

  const rivit: RaporttiRivi[] = [];
  const nolla = Euro.fromCents(0);
  let kertynyt = nolla;
  let edellinenValisumma = false;

  maaritys.rivit.forEach((maaritysrivi, kaavarivi) => {
    if (typeof maaritysrivi.V === 'number' && maaritysrivi.V > 0 && !rivit.at(-1)?.tyhja) {
      rivit.push({ teksti: '', sisennys: 0, lihava: false, arvo: null, tyhja: true });
    }

    const kaavateksti = typeof maaritysrivi.L === 'string' ? maaritysrivi.L : '';
    const selite = maaritysrivi[kieli];
    const rivi: RaporttiRivi = {
      teksti: typeof selite === 'string' ? selite : '',
      sisennys: typeof maaritysrivi.S === 'number' ? maaritysrivi.S : 0,
      lihava: typeof maaritysrivi.M === 'string' && maaritysrivi.M.includes('bold'),
      arvo: null,
      kaavarivi,
    };
    if (kaavateksti === '') {
      if (valinnat.kaikkiRivit) rivi.kaavaLaji = 'otsikko';
      rivit.push(rivi);
      return;
    }

    const kaava = jasennaKaava(kaavateksti);
    if (!valinnat.kaikkiRivit && edellinenValisumma && kaava.lisaaValisumma) return;

    const numerot = tilitAlueille(kaava.alueet, tilinumerot);
    const ohitettava = !kaava.lisaaValisumma && numerot.length === 0 && !kaava.naytaTyhja;
    if (ohitettava && !valinnat.kaikkiRivit) return;

    if (valinnat.kaikkiRivit) {
      if (kaava.lisaaValisumma) rivi.kaavaLaji = 'valisumma';
      else if (ohitettava) rivi.kaavaLaji = 'ohitettava';
    }
    rivit.push(rivi);
    edellinenValisumma = kaava.lisaaValisumma;

    let summa = nolla;
    const naytaErittelyt = valinnat.erittelyt && kaava.naytaErittelyt;
    for (const numero of numerot) {
      const tili = lehtitilit.get(numero);
      const luonne = tili?.luonne ?? Luonne.TUNTEMATON;
      if (kaava.vainTulot && !onko(luonne, Luonne.TULO)) continue;
      if (kaava.vainMenot && !onko(luonne, Luonne.MENO)) continue;

      const saldo = saldot.get(numero) ?? nolla;
      summa = Euro.add(summa, saldo);
      if (naytaErittelyt && tili && saldo !== 0) {
        rivit.push({
          teksti: `${numero} ${tili.nimi[kieli] ?? tili.nimi.fi ?? ''}`,
          sisennys: rivi.sisennys + 1,
          lihava: false,
          arvo: saldo,
          tili: numero,
          kaavarivi,
        });
      }
    }
    if (!kaava.otsikko) {
      if (kaava.laskeSummaan) kertynyt = Euro.add(kertynyt, summa);
      rivi.arvo = kaava.lisaaValisumma ? Euro.add(summa, kertynyt) : summa;
    }
  });

  return rivit;
}

export interface RaporttiParams {
  muoto: string; // e.g. 'tase/yleinen' | 'tulos/yleinen'
  pvm: IsoDate;
  alkupvm?: IsoDate;
  /** Tilikohtaiset erittelyt '*'-riveille (oletus pois). */
  erittelyt?: boolean;
  /** Kaikki kaavarivit mukaan (ks. TulkintaValinnat.kaikkiRivit); oletus pois. */
  kaikkiRivit?: boolean;
  /** Vain tuloslaskelmalle (taseella ohitetaan): kohdennuksen id, 0 = Yleinen; ks.
   *  kohdennusSuodatin. Puuttuu = kaikki viennit. */
  kohdennus?: number;
}

/** Asetuksiin tallennettu raporttikaava nimellä (esim. 'tulos/yleinen'); EIRAPORTTIA puuttuessa. */
export async function haeRaporttiMaaritys(
  storage: Storage,
  muoto: string,
): Promise<RaporttiMaaritys> {
  const asetukset = await storage.getAsetukset();
  const json = asetukset[muoto];
  if (!json) throw new ResourceError('EIRAPORTTIA', `Raporttia ${muoto} ei ole määritetty`);
  return JSON.parse(json) as RaporttiMaaritys;
}

/** Render a named report layout (stored in settings) for the given period. */
export async function laadiRaportti(
  storage: Storage,
  env: ResourceEnv,
  params: RaporttiParams,
): Promise<RaporttiRivi[]> {
  const maaritys = await haeRaporttiMaaritys(storage, params.muoto);

  const onTase = params.muoto.startsWith('tase');
  const suodatin =
    !onTase && params.kohdennus !== undefined
      ? kohdennusSuodatin(await storage.getKohdennukset(), params.kohdennus)
      : {};
  const saldot = await haeSaldot(storage, env, {
    pvm: params.pvm,
    ...(params.alkupvm !== undefined ? { alkupvm: params.alkupvm } : {}),
    ...(onTase ? { tase: true } : { tuloslaskelma: true }),
    ...suodatin,
  });
  const chart = await storage.getChart();
  return tulkitseRaportti(maaritys, saldot, chart, 'fi', {
    erittelyt: params.erittelyt === true,
    kaikkiRivit: params.kaikkiRivit === true,
  });
}
