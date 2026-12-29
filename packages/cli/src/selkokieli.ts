import { muotoilePvm } from '@penni/euro';
import { prosenttina } from '@penni/tyokalut';

/**
 * Työkalun tulos ihmisen luettavaksi ennen yleistä tulostusta (tulostus.ts): numerokoodeille
 * nimet ja tiliotteen riveille tiiviit sarakkeet. JSON-tuloste ja MCP saavat raakatuloksen.
 */

type Olio = Record<string, unknown>;

const TYYPIT: Record<number, string> = {
  0: 'muu',
  90: 'tuonti',
  100: 'meno',
  110: 'verkkolasku',
  120: 'kululasku',
  200: 'tulo',
  210: 'myyntilasku',
  214: 'hyvityslasku',
  216: 'maksumuistutus',
  300: 'siirto',
  400: 'tiliote',
  500: 'palkka',
  700: 'muistio',
  800: 'liitetieto',
};

const TILAT: Record<number, string> = {
  0: 'poistettu',
  5: 'mallipohja',
  10: 'hylätty',
  20: 'saapunut',
  30: 'tarkastettu',
  40: 'hyväksytty',
  50: 'luonnos',
  80: 'valmis lasku',
};

const koodinNimi = (nimi: string | undefined, koodi: number): string =>
  nimi === undefined ? String(koodi) : `${nimi} (${koodi})`;

/** Tositteen tyyppi ja tila nimettyinä; numero 0 tarkoittaa, ettei numeroa vielä ole. */
function tositteenKoodit(olio: Olio): Olio {
  const { tyyppi, tila, tunniste } = olio;
  return {
    ...olio,
    ...(typeof tyyppi === 'number' ? { tyyppi: koodinNimi(TYYPIT[tyyppi], tyyppi) } : {}),
    ...(typeof tila === 'number'
      ? { tila: koodinNimi(tila >= 100 ? 'kirjattu' : TILAT[tila], tila) }
      : {}),
    ...(tunniste === 0 ? { tunniste: null } : {}),
  };
}

const RIVIN_TILAT: Record<string, string> = {
  joKirjattu: 'jo kirjattu',
  luonnosOlemassa: 'luonnos olemassa',
  valmis: 'kuitti täsmää',
  nimitasmays: 'kuitin summa ei täsmää',
  kuittiPuuttuu: 'kuitti puuttuu',
  omaPaaoma: 'oma pääoma',
};

const TILIN_LAHTEET: Record<string, string> = {
  historia: 'historiasta',
  saanto: 'sääntö',
  omistaja: 'omistaja',
  alvvelka: 'alv-velka',
  vakioviite: 'vakioviite',
  kuitti: 'kuitista',
  valittu: 'valittu',
  oletus: 'OLETUS',
};

const ALVIN_LAHTEET: Record<string, string> = {
  valinta: 'valittu',
  kuitti: 'kuitilta',
  ehdotus: 'ehdotus',
};

/** `tiliote`-työkalun rivi siltä osin kuin tekstituloste sitä lukee. */
interface TilioteRivi {
  nro: number;
  pvm: string;
  nimi: string;
  viite: string | null;
  /** null, kun rivin summa on piilotettu (palkka). */
  maara: { eur: string } | null;
  tila: string;
  kirjattuTunniste: string | null;
  tosite: number | null;
  kuitti: { nimi: string } | null;
  kuittiLiitetty: boolean;
  ehdotus: { otsikko: string | null } | null;
  kirjaus: {
    tili: number;
    tilinNimi: string | null;
    tilinLahde: string;
    alv: { alvKoodi: number; alvProsentti: number }[];
    alvLahde: string | null;
  } | null;
  luonnos: number | null;
  huomautus: string | null;
  virhe: string | null;
}

interface TilioteTulos {
  kausi: { alkaa: string; loppuu: string } | null;
  kirjanpito: { selitys: string | null } | null;
  lukumaarat: Record<string, number>;
  rivit: TilioteRivi[];
  ilmanEhdotusta: number[];
  ilmanKuittia: number[];
  luonnokset: number[] | null;
}

function kirjauksenAlv(kirjaus: NonNullable<TilioteRivi['kirjaus']>): string {
  if (kirjaus.alvLahde === null) return 'ei alv:tä';
  const verot = kirjaus.alv.map((a) => `${prosenttina(a.alvProsentti)} koodi ${a.alvKoodi}`);
  return `${verot.join(' + ')} (${ALVIN_LAHTEET[kirjaus.alvLahde] ?? kirjaus.alvLahde})`;
}

function tilioteRivi(r: TilioteRivi): Olio {
  const { kirjaus } = r;
  return {
    nro: r.nro,
    pvm: r.pvm,
    nimi: r.nimi,
    viite: r.viite,
    summa: r.maara,
    tila: RIVIN_TILAT[r.tila] ?? r.tila,
    tili:
      kirjaus &&
      `${kirjaus.tili} ${kirjaus.tilinNimi ?? ''} (${TILIN_LAHTEET[kirjaus.tilinLahde] ?? kirjaus.tilinLahde})`,
    alv: kirjaus && kirjauksenAlv(kirjaus),
    otsikko: r.ehdotus?.otsikko,
    kuitti: r.kuitti && `${r.kuitti.nimi}${r.kuittiLiitetty ? ' (liitetty)' : ''}`,
    numero: r.kirjattuTunniste,
    'tositteen id': r.tosite ?? r.luonnos,
    huomautus: r.huomautus,
    virhe: r.virhe,
  };
}

const onTyhja = (arvo: unknown): boolean => arvo === null || arvo === undefined || arvo === '';

/** Jättää pois sarakkeet, joissa ei ole yhdelläkään rivillä mitään. */
function ilmanTyhjiaSarakkeita(rivit: Olio[]): Olio[] {
  const avaimet = Object.keys(rivit[0] ?? {}).filter((a) => rivit.some((r) => !onTyhja(r[a])));
  return rivit.map((r) => Object.fromEntries(avaimet.map((a) => [a, r[a]])));
}

function tilioteTekstiksi(raaka: Olio): Olio {
  const t = raaka as unknown as TilioteTulos;
  const maarat = Object.entries(t.lukumaarat).filter(([, n]) => n > 0);
  const luettelo = (numerot: readonly number[]): string =>
    t.rivit
      .filter((r) => numerot.includes(r.nro))
      .map((r) => `rivi ${r.nro} ${r.nimi}${r.maara ? ` ${r.maara.eur}` : ''}`)
      .join('; ') || 'ei yhtään';
  const { pankkitili, muoto, saldot, kuititIlmanTapahtumaa, tilioteTosite } = raaka;
  const oletustililla = t.ilmanEhdotusta.filter(
    (nro) => t.luonnokset === null || t.rivit.some((r) => r.nro === nro && r.luonnos !== null),
  );
  return {
    pankkitili,
    muoto,
    kausi: t.kausi && `${muotoilePvm(t.kausi.alkaa)}–${muotoilePvm(t.kausi.loppuu)}`,
    saldot,
    kirjanpito: t.kirjanpito?.selitys ?? t.kirjanpito,
    'rivien tilat': maarat.map(([tila, n]) => `${RIVIN_TILAT[tila] ?? tila} ${n} kpl`).join(', '),
    'kuitti puuttuu': luettelo(t.ilmanKuittia),
    ...(oletustililla.length > 0
      ? {
          'tili puuttuu': t.luonnokset
            ? `Luonnos tehtiin oletustilille, koska tiliehdotusta ei ollut: ${luettelo(oletustililla)}. Tarkista tili.`
            : `Tiliehdotusta ei ole, joten luonnos menisi oletustilille: ${luettelo(oletustililla)}. ` +
              `Anna oikea tili: --luonnokset --rivit '[{"nro":${oletustililla[0]},"tili":7300}]'`,
        }
      : {}),
    luonnokset:
      t.luonnokset === null
        ? 'ei luotu, tämä on esikatselu (--luonnokset luo ne)'
        : t.luonnokset.length === 0
          ? 'ei uusia'
          : `${t.luonnokset.length} uutta, tositteiden id:t ${t.luonnokset.join(', ')} (eivät vielä kirjanpidossa)`,
    tilioteTosite,
    kuititIlmanTapahtumaa,
    rivit: ilmanTyhjiaSarakkeita(t.rivit.map(tilioteRivi)),
  };
}

export function selkokielella(tyokalu: string, tulos: unknown): unknown {
  if (tulos === null || typeof tulos !== 'object' || Array.isArray(tulos)) return tulos;
  const olio = tulos as Olio;
  if (tyokalu === 'tiliote' && Array.isArray(olio.rivit)) return tilioteTekstiksi(olio);
  if (tyokalu === 'tilit_haku' && typeof olio.piilossa === 'number') {
    const { rajattu: _rajattu, piilossa: _piilossa, ...muut } = olio;
    return muut;
  }
  if (['tosite', 'tosite_luonnos', 'luonnos_muokkaus'].includes(tyokalu))
    return tositteenKoodit(olio);
  if (tyokalu === 'tositteet_haku' && Array.isArray(olio.tositteet))
    return { ...olio, tositteet: olio.tositteet.map(tositteenKoodit) };
  return tulos;
}
