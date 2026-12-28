import type { KpClient } from '@penni/asiakas';
import {
  AlvKoodi,
  type KirjausEhdotus,
  type Kuitti,
  type Kuittilahde,
  type Kumppani,
  Luonne,
  type Tili,
  type TilinLahde,
  type TilioteTiedot,
  type Tilitapahtuma,
  type TositeAsetukset,
  type TositeSyote,
  TositeTila,
  TositeTyyppi,
  type TyolistaRivi,
  type TyolistaTila,
  etsiKumppaniNimella,
  lataaKartta,
  lueTasmaysSaannot,
  muodostaTyolista,
  onko,
  onkoAlvVelvollinen,
  onkoOmistajanLiike,
  riviTositteeksi,
  rivinTili,
  siirraPaivia,
  summaTasmaa,
  tasmayksenPankkitili,
  tilinAlvOletus,
  nimi as tilinNimi,
  tilioteTiedoiksi,
  tiliotteenOtsikko,
  tyolistanTositeAsetukset,
  veroTyyppi,
} from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { z } from 'zod/v4';
import {
  ALV_KOODIT_TEKSTI,
  type AlvValinta,
  RIVIT_ESIMERKKI,
  prosenttina,
  valinnanAlv,
} from '../alvValinta.js';
import { type TyokaluEnv, TyokaluVirhe, maaritaTyokalu, pvmSchema, raha } from '../tyokalu.js';
import { type TiedostoSyote, liitaTavut, puraTiedosto, tiedostonimiSchema } from './liiteLisays.js';

const sentit = z.number().int();

const tilitapahtumaSchema = z.object({
  pvm: pvmSchema,
  nimi: z.string(),
  viite: z.string().optional(),
  maara: sentit, // etumerkillinen: negatiivinen = raha ulos
  viesti: z.string().optional(),
  alkuperainen: z.object({ valuutta: z.string(), maara: sentit }).optional(),
  arkistotunnus: z.string().optional(), // pankin arkistotunnus (camt/TITO/CSV)
  iban: z.string().optional(), // vastapuolen IBAN
});

/** Luettu tiliote (`@penni/luku` lueTiliotePdf -> engine Tiliote), rahat sentteinä. */
const tilioteSchema = z.object({
  muoto: z.enum(['kuukausitiliote', 'tapahtumat']).optional(),
  kausi: z.object({ alkaa: pvmSchema, loppuu: pvmSchema }).optional(),
  alkusaldo: sentit.optional(),
  loppusaldo: sentit.optional(),
  iban: z.string().optional(),
  tapahtumat: z.array(tilitapahtumaSchema),
});

/** Luettu kuitti (`@penni/luku` pdfTekstiLukija -> engine Kuitti), rahat sentteinä. */
const kuittiSchema = z.object({
  myyja: z.string().optional(),
  ytunnus: z.string().optional(),
  pvm: pvmSchema.optional(),
  erapvm: pvmSchema.optional(),
  valuutta: z.string(),
  bruttoSumma: sentit.optional(),
  veloitettuEur: sentit.optional(),
  alv: z.array(
    z.object({
      kanta: z.number(),
      netto: sentit.optional(),
      vero: sentit.optional(),
      brutto: sentit.optional(),
    }),
  ),
  kaanteinenAlv: z.boolean().optional(),
  alue: z.enum(['EU', 'MUU']).optional(),
  luottamus: z.number().optional(),
});

/** Kuittitiedosto: sisältö ja siitä luetut tiedot, tai `lukuvirhe`, jos tekstiä ei saatu. */
const kuittitiedostoSchema = z.object({
  nimi: tiedostonimiSchema,
  tyyppi: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  data: z.string().min(1),
  kuitti: kuittiSchema.optional(),
  lukuvirhe: z.string().optional(),
});

/**
 * Kirjattavaksi valittu rivi; annetut kentät ohittavat ehdotuksen. Tuntematon kenttä (esim. `alv`)
 * hylätään, jottei kutsujan ilmoittama alv katoa hiljaa.
 */
export const rivivalintaSchema = z.strictObject({
  nro: z.number().int().min(1).describe('Rivin numero tiliotteella'),
  tili: z.number().int().optional().describe('Kulu- tai tulotili'),
  alvKoodi: z
    .number()
    .int()
    .optional()
    .describe('Tarvitaan vain, kun kyse ei ole tavallisesta kotimaan ostosta tai myynnistä'),
  alvProsentti: z
    .number()
    .optional()
    .describe('Verokanta, esim. 25.5; 0 = ei alv:tä. Pois jätettynä alv tulee kuitilta'),
  otsikko: z.string().min(1).optional(),
});
type Rivivalinta = z.output<typeof rivivalintaSchema>;

/** Skeeman tapahtuma moottorin Tilitapahtumaksi (sentit brändätyksi Cents-tyypiksi). */
function tapahtumaksi(t: z.output<typeof tilitapahtumaSchema>): Tilitapahtuma {
  return {
    pvm: t.pvm,
    nimi: t.nimi,
    maara: t.maara as Cents,
    ...(t.viite !== undefined ? { viite: t.viite } : {}),
    ...(t.viesti !== undefined ? { viesti: t.viesti } : {}),
    ...(t.arkistotunnus !== undefined ? { arkistotunnus: t.arkistotunnus } : {}),
    ...(t.iban !== undefined ? { iban: t.iban } : {}),
    ...(t.alkuperainen !== undefined
      ? {
          alkuperainen: { valuutta: t.alkuperainen.valuutta, maara: t.alkuperainen.maara as Cents },
        }
      : {}),
  };
}

function tiliNimi(chart: readonly Tili[], numero: number): string | null {
  const tili = chart.find((t) => t.numero === numero);
  return tili ? tilinNimi(tili) : null;
}

/** Rivin tila tuloksessa: luonnos erotetaan kirjatusta, koska vain kirjattu on kirjanpidossa. */
type RivinTila = TyolistaTila | 'luonnosOlemassa';

/** Miten rivin luonnos kirjataan (esikatselussa: kirjattaisiin). Ei summia. */
interface RivinKirjaus {
  tili: number;
  tilinNimi: string | null;
  /** `oletus` = ehdotusta ei ollut, tilikartan ensimmäinen kulu- tai myyntitili. */
  tilinLahde: TilinLahde | 'oletus';
  /** Kulu- tai tuloviennin alv; useita, kun kuitilla on monta kantaa. */
  alv: AlvValinta[];
  /** Mistä alv tuli; null = ei alv:tä. */
  alvLahde: 'valinta' | 'kuitti' | 'ehdotus' | null;
}

interface RiviTulos {
  nro: number;
  pvm: string;
  nimi: string;
  viite: string | null;
  maara: ReturnType<typeof raha>;
  tila: RivinTila;
  /** Tosi vain, kun tapahtuma on kirjanpidossa; aiempi luonnos ei ole. */
  kirjattu: boolean;
  kirjattuTunniste: string | null;
  /** Kirjatun tositteen tai aiemman luonnoksen id. */
  tosite: number | null;
  /** Tositteella jo olevien liitteiden määrä; null, kun riviä ei ole kirjattu. */
  liitteita: number | null;
  /** Riville täsmäävä kuittitiedosto ja se, täsmäsikö summa vai vain myyjän nimi. */
  kuitti: { nimi: string; tasmays: 'summa' | 'nimi' } | null;
  /** Liitettiinkö kuitti tällä ajolla. */
  kuittiLiitetty: boolean;
  ehdotus: {
    tili: number;
    tilinNimi: string | null;
    alvKoodi: number;
    alvProsentti: number;
    otsikko: string | null;
    peruste: string;
  } | null;
  /** Null, kun rivistä ei tehdä luonnosta (jo tehty, tai oma pääoma ilman valintaa). */
  kirjaus: RivinKirjaus | null;
  /** Tällä ajolla luodun luonnoksen id. */
  luonnos: number | null;
  /** Tarkistettavaa ihmiselle tai agentille; ei estä luonnosta. */
  huomautus: string | null;
  /** Luonnoksen tai kuitin virhe (vain luonnokset); rivikohtainen, ei keskeytä muita rivejä. */
  virhe: string | null;
}

function riviTulokseksi(
  rivi: TyolistaRivi,
  nro: number,
  chart: readonly Tili[],
  liitteita: number | null,
): RiviTulos {
  const { tapahtuma, ehdotus } = rivi;
  return {
    nro,
    pvm: tapahtuma.pvm,
    nimi: tapahtuma.nimi,
    viite: tapahtuma.viite ?? null,
    maara: raha(tapahtuma.maara),
    tila: rivi.kirjattuLuonnos ? 'luonnosOlemassa' : rivi.tila,
    kirjattu: rivi.tila === 'joKirjattu' && !rivi.kirjattuLuonnos,
    kirjattuTunniste: rivi.kirjattuLuonnos ? null : (rivi.kirjattuTunniste ?? null),
    tosite: rivi.kirjattuTosite ?? null,
    liitteita,
    kuitti: rivi.kuitti
      ? {
          nimi: rivi.kuitti.tiedosto,
          tasmays: summaTasmaa(rivi.kuitti.kuitti, Math.abs(tapahtuma.maara)) ? 'summa' : 'nimi',
        }
      : null,
    kuittiLiitetty: false,
    ehdotus: ehdotus
      ? {
          tili: ehdotus.tili,
          tilinNimi: tiliNimi(chart, ehdotus.tili),
          alvKoodi: ehdotus.alvKoodi,
          alvProsentti: ehdotus.alvProsentti,
          otsikko: ehdotus.otsikko ?? null,
          peruste: ehdotus.peruste,
        }
      : null,
    kirjaus: null,
    luonnos: null,
    huomautus: null,
    virhe: null,
  };
}

interface Kirja {
  chart: readonly Tili[];
  asetukset: TositeAsetukset;
  kumppanit: readonly Kumppani[];
  alvVelvollinen(pvm: string): boolean;
}

/**
 * Tarkistettavaa rivin alv:ssä. Kutsujan valinta toteutetaan aina, mutta lain tai rivin suunnan
 * kanssa ristiriitainen valinta kerrotaan; samoin kuitin alv, jota ei vähennetty.
 */
function alvHuomautus(
  rivi: TyolistaRivi,
  tilinumero: number,
  valinta: Rivivalinta | undefined,
  alv: AlvValinta | undefined,
  kirja: Kirja,
): string | null {
  const tili = kirja.chart.find((t) => t.numero === tilinumero && t.otsikkotaso === 0);
  const { pvm, maara } = rivi.tapahtuma;
  const edustus = maara < 0 && tili?.tyyppiKoodi === 'DH';
  if (alv === undefined) {
    const kuitilla = rivi.kuitti?.kuitti.alv.some((e) => e.kanta > 0) ?? false;
    if (!kuitilla) return null;
    if (!kirja.alvVelvollinen(pvm))
      return 'Kuitin alv:tä ei vähennetä, koska yritys ei ole alv-velvollinen.';
    return edustus ? 'Kuitin alv:tä ei vähennetä edustuskulusta.' : null;
  }
  if (alv.alvProsentti === 0) return null;
  if (!kirja.alvVelvollinen(pvm))
    return 'Yritys ei ole alv-velvollinen tänä päivänä: tarkista, kuuluuko riville alv.';
  if (edustus && !veroTyyppi(alv.alvKoodi)?.kaanteinen)
    return 'Edustuskulun alv:tä ei saa vähentää (AVL 114 §): tarkista annettu alv.';
  if (valinta?.alvKoodi !== undefined || !tili) return null;
  const oletus = tilinAlvOletus(tili, pvm).alvKoodi;
  if (veroTyyppi(oletus)?.kaanteinen)
    return `Alv kirjattiin kotimaan koodilla ${alv.alvKoodi}, mutta tilin tavallinen alv-koodi on ${oletus}: tarkista.`;
  if (maara > 0 && onko(tili.luonne, Luonne.MENO))
    return `Alv kirjattiin myynnin koodilla ${AlvKoodi.MYYNNIT_NETTO}, mutta tili on kulutili. Ostohyvitykselle anna alvKoodi ${AlvKoodi.OSTOT_NETTO}.`;
  if (maara < 0 && onko(tili.luonne, Luonne.TULO))
    return `Alv kirjattiin oston koodilla ${AlvKoodi.OSTOT_NETTO}, mutta tili on tulotili. Myynnin hyvitykselle anna alvKoodi ${AlvKoodi.MYYNNIT_NETTO}.`;
  return null;
}

/** Tapahtuman kumppani kirjan kumppaneista; uutta ei luoda. */
function rivinKumppani(
  rivi: TyolistaRivi,
  otsikko: string | undefined,
  kumppanit: readonly Kumppani[],
): number | undefined {
  // Otsikko ensin, kuten moottori tekee tallentaessaan; kutsujan oma otsikko ei aina nimeä myyjää.
  for (const nimi of [otsikko, rivi.kuitti?.kuitti.myyja, rivi.tapahtuma.nimi]) {
    const kumppani = nimi ? etsiKumppaniNimella(nimi, kumppanit) : undefined;
    if (kumppani) return kumppani.id;
  }
  return undefined;
}

/**
 * Rivin tosite ja se, miten se kirjataan. Sama sääntö kuin työpöydän täsmäytysnäkymässä: tilin voi
 * vaihtaa, ja alv tulee silti kuitilta; ilman kuittia alv vähennetään vain, kun tili on historian
 * ehdottama. Valinnan alv ohittaa kuitin ja ehdotuksen.
 */
function rivinTosite(
  rivi: TyolistaRivi,
  valinta: Rivivalinta | undefined,
  kirja: Kirja,
): { syote: TositeSyote; kirjaus: RivinKirjaus; huomautus: string | null } {
  const { chart, asetukset } = kirja;
  const alv = valinta && valinnanAlv(valinta, rivi.tapahtuma.maara);
  const ehdotettu = rivinTili(rivi, asetukset.menotiliSaannot ?? []);
  const valittu = valinta?.tili ?? (alv ? ehdotettu?.tili : undefined);
  if (alv && valittu === undefined)
    throw new TyokaluVirhe('SYOTE', 'Rivillä ei ole ehdotettua tiliä; anna myös tili.');
  if (valittu !== undefined && tiliNimi(chart, valittu) === null)
    throw new TyokaluVirhe('TILIPUUTTUU', `Tiliä ${valittu} ei ole tilikartassa.`);

  let kirjattava: TyolistaRivi = valittu !== undefined ? { ...rivi, tili: valittu } : rivi;
  if (alv && valittu !== undefined) {
    const vanha = rivi.ehdotus?.tili === valittu ? rivi.ehdotus : undefined;
    const ehdotus: KirjausEhdotus = { peruste: 'nimi', ...vanha, tili: valittu, ...alv };
    const { kuitti: _kuitti, ...ilmanKuittia } = kirjattava;
    kirjattava = { ...ilmanKuittia, ehdotus };
  } else if (rivi.kuitti && !kirja.alvVelvollinen(rivi.tapahtuma.pvm)) {
    const kuitti: Kuitti = { ...rivi.kuitti.kuitti, alv: [], kaanteinenAlv: false };
    kirjattava = { ...kirjattava, kuitti: { ...rivi.kuitti, kuitti } };
  }

  const syote = riviTositteeksi(kirjattava, chart, asetukset);
  if (valinta?.otsikko !== undefined) syote.otsikko = valinta.otsikko;
  if (syote.kumppani === undefined) {
    const kumppani = rivinKumppani(rivi, syote.otsikko, kirja.kumppanit);
    if (kumppani !== undefined) syote.kumppani = kumppani;
  }

  // Kulu- ja tuloviennit: kaikki paitsi pankki (viimeinen) ja verot (koodi vähintään 100).
  const perusviennit = syote.viennit.slice(0, -1).filter((v) => v.alvKoodi < 100);
  const tili = perusviennit[0]?.tili ?? valittu ?? 0;
  const verot = perusviennit.map(({ alvKoodi, alvProsentti }) => ({ alvKoodi, alvProsentti }));
  const verollinen = verot.some((v) => v.alvKoodi !== AlvKoodi.EIALV);
  const vaihdettu = valinta?.tili !== undefined && valinta.tili !== ehdotettu?.tili;
  return {
    syote,
    kirjaus: {
      tili,
      tilinNimi: tiliNimi(chart, tili),
      tilinLahde: vaihdettu ? 'valittu' : (ehdotettu?.lahde ?? 'oletus'),
      alv: verot,
      alvLahde: alv ? 'valinta' : !verollinen ? null : rivi.kuitti ? 'kuitti' : 'ehdotus',
    },
    huomautus: alvHuomautus(rivi, tili, valinta, alv, kirja),
  };
}

/** Aiempi luonnos tehtiin ilman kuittia: nyt liitetyn kuitin alv ei tule siihen itsestään. */
async function alvJaiPois(
  client: KpClient,
  id: number,
  rivi: TyolistaRivi,
  kirja: Kirja,
): Promise<string | null> {
  const kannat = rivi.kuitti?.kuitti.alv.map((e) => e.kanta).filter((k) => k > 0) ?? [];
  if (kannat.length === 0 || !kirja.alvVelvollinen(rivi.tapahtuma.pvm)) return null;
  const luonnos = await client.haeTosite(id);
  const tyypit = new Map(kirja.chart.map((t) => [t.numero, t.tyyppiKoodi]));
  if (!luonnos || luonnos.viennit.some((v) => v.alvKoodi !== 0 || tyypit.get(v.tili) === 'DH'))
    return null;
  return `Kuitti liitettiin luonnokseen, jolla ei ole alv:tä, mutta kuitilla on (${kannat.map(prosenttina).join(', ')}). Korjaa luonnoksen viennit tai poista luonnos ja aja tiliote uudelleen.`;
}

/** Miksi kirjanpidon saldo eroaa tiliotteen alkusaldosta, yhtenä virkkeenä. */
function saldoeronSelitys(pvm: string, tiliotteella: Cents, kirjassa: Cents): string {
  return `Tiliotteen mukaan tilillä oli ${muotoilePvm(pvm)} ${muotoileEuro(tiliotteella)}, mutta kirjanpidossa ${muotoileEuro(kirjassa)}: kirjanpidosta puuttuu luultavasti tilinavaus (alkusaldot) tai aiempien kuukausien kirjauksia, eikä luonnoksia lasketa saldoon.`;
}

/**
 * Tallentaa tiliotteen luonnokseksi (tyyppi TILIOTE) alkuperäinen tiedosto liitteenä, kuten
 * täsmäytysnäkymän "Tallenna tiliote tositteeksi" — mutta luonnoksena, koska agentti ei kirjaa.
 * Sama tili ja kausi tallennetaan vain kerran.
 */
async function tallennaTiliote(
  client: KpClient,
  tiedot: TilioteTiedot,
  tiedosto: TiedostoSyote,
  env: TyokaluEnv,
): Promise<{ tosite: number; uusi: boolean }> {
  const tavut = puraTiedosto(tiedosto, TILIOTTEEN_TYYPIT);
  const haku = { tyyppi: TositeTyyppi.TILIOTE };
  const [kirjatut, luonnokset] = await Promise.all([
    client.listaaTositteet({ ...haku, bucket: 'kirjanpidossa' }),
    client.listaaTositteet({ ...haku, bucket: 'luonnos' }),
  ]);
  const olemassa = [...kirjatut, ...luonnokset].find((t) =>
    t.tiliote
      ? t.tiliote.tili === tiedot.tili &&
        t.tiliote.alkupvm === tiedot.alkupvm &&
        t.tiliote.loppupvm === tiedot.loppupvm
      : // Käsin tai Kitsaksesta tuotu tiliotetosite ilman kausitietoja.
        t.pvm === tiedot.loppupvm && t.viennit.length === 0,
  );
  if (olemassa) return { tosite: olemassa.id, uusi: false };
  const tosite = await client.luoTosite({
    pvm: tiedot.loppupvm,
    tyyppi: TositeTyyppi.TILIOTE,
    tila: TositeTila.LUONNOS,
    sarja: '',
    otsikko: tiliotteenOtsikko(tiedot),
    viennit: [],
    tiliote: tiedot,
  });
  await liitaTavut(client, tosite.id, tiedosto, tavut, env);
  return { tosite: tosite.id, uusi: true };
}

/** Tiliotetiedoston MIME-tyypit (engine TILIOTTEEN_MIME); vain PDF:llä on tarkistettavat alkutavut. */
const TILIOTTEEN_TYYPIT = ['application/pdf', 'application/xml', 'text/plain', 'text/csv'] as const;

/**
 * Tiliotteen täsmäytys kirjanpitoon — sama moottorin polku (`muodostaTyolista`) kuin
 * työpöydän Täsmäytys-näkymässä. Työkalu ottaa JO LUETUN tiliotteen (kausi, saldot,
 * tapahtumat), ei tiedostoa: PDF:n lukee kutsuja (CLI) levyltä `@penni/luku`-paketilla.
 */
export const tiliote = maaritaTyokalu({
  nimi: 'tiliote',
  kuvaus: `Täsmäyttää luetun pankin tiliotteen kirjanpitoon. Syötteet: tiliote (kausi, alkusaldo, loppusaldo ja tapahtumat sentteinä), tili (valinnainen pankkitilin numero; oletus kirjan täsmäytyksen pankkitili) ja luonnokset (valinnainen; true luo kirjaamattomista riveistä luonnostositteet). Palauttaa saldotarkistukset (tapahtumien summa = loppusaldo − alkusaldo; tiliotteen alkusaldo = kirjanpidon pankkisaldo kautta edeltävänä päivänä, ja kirjanpito.selitys kertoo erosta) ja jokaisesta tapahtumasta tilan: joKirjattu (sama summa on kirjanpidossa pankkitilillä ±2 päivää; kirjattuTunniste kertoo tositteen), luonnosOlemassa (rivistä on jo luonnos, id kentässä tosite; se EI ole vielä kirjanpidossa), valmis (kuitti täsmää), nimitasmays (kuitin summa ei täsmää), kuittiPuuttuu tai omaPaaoma. ehdotus on kirjaushistorian ehdotus. kirjaus kertoo tilin ja alv:n, joilla luonnos tehdään: tilinLahde "oletus" tarkoittaa, ettei ehdotusta ole ja rivi menisi tilikartan oletustilille. Nämä rivit luettelee ilmanEhdotusta: anna niille tili kentässä rivit. Luonnokset luodaan kirjaamattomista riveistä omaa pääomaa lukuun ottamatta; luotujen id:t palautetaan riveillä kentässä luonnos. rivit (valinnainen, vain luonnosten kanssa) rajaa luonnokset annettuihin riveihin (nro) — myös omaPaaoma-riveihin — ja korjaa ehdotusta kentillä tili, alvProsentti, alvKoodi ja otsikko, esim. ${RIVIT_ESIMERKKI}. ALV: jätä alv pois, kun riville täsmää kuitti — alv tulee kuitilta, vaikka vaihdat tilin; ilman kuittia alv:tä ei vähennetä, ellei historian ehdotus sitä kerro. Pelkkä alvProsentti tarkoittaa kotimaan ostoa (21) tai myyntiä (11), 0 tarkoittaa ei alv:tä. Annettu alv voittaa kuitin. alvKoodi tarvitaan vain muihin tapauksiin, ja verolliset koodit vaativat myös alvProsentin. Koodit: ${ALV_KOODIT_TEKSTI}. Edustuskulusta alv:tä ei vähennetä. Valinta, jota ei voi toteuttaa, tulee rivin virhe-kenttään eikä rivistä tehdä luonnosta; huomautus kertoo tarkistettavasta. kuitit (valinnainen) täsmäytetään riveihin summan, päivän ja myyjän perusteella; luonnosten kanssa kuitti liitetään uuteen luonnokseen tai tositteeseen, jolla ei ole liitettä. ilmanKuittia luettelee niiden rivien numerot (nro, ei lukumäärä), joilta kuitti puuttuu yhä, ja kuititIlmanTapahtumaa kuitit, joille ei löytynyt riviä. lukematta (valinnainen) on tiedostot, joista ei saatu kuittia (nimi, syy); ne tulevat samaan listaan. tallennaTiliote (valinnainen tiedosto, vain luonnosten kanssa) tallentaa tiliotteen luonnostositteeksi. Aja ensin ilman luonnoksia ja tarkista kirjaus-kentät.`,
  kirjoittava: true,
  syote: z.object({
    tiliote: tilioteSchema,
    tili: z.number().int().optional(),
    luonnokset: z.boolean().optional(),
    rivit: z.array(rivivalintaSchema).min(1).optional(),
    kuitit: z.array(kuittitiedostoSchema).optional(),
    lukematta: z.array(z.object({ nimi: tiedostonimiSchema, syy: z.string() })).optional(),
    tallennaTiliote: z
      .object({
        nimi: tiedostonimiSchema,
        tyyppi: z.enum(TILIOTTEEN_TYYPIT),
        data: z.string().min(1),
      })
      .optional(),
  }),
  async suorita(client, syote, env) {
    if (syote.luonnokset !== true && (syote.rivit || syote.tallennaTiliote))
      throw new TyokaluVirhe(
        'SYOTE',
        'rivit ja tallennaTiliote toimivat vain, kun luonnokset luodaan (luonnokset: true).',
      );
    const init = await client.haeInit();
    const chart = lataaKartta(init.tilit);
    const saannot = lueTasmaysSaannot(init.asetukset);
    const pankkitili = syote.tili ?? tasmayksenPankkitili(init.asetukset, chart);
    if (pankkitili === undefined)
      throw new TyokaluVirhe(
        'EIPANKKITILIA',
        'Kirjasta ei löydy pankkitiliä; anna pankkitilin numero (tili).',
      );
    if (!chart.some((t) => t.numero === pankkitili))
      throw new TyokaluVirhe('TILIPUUTTUU', `Tiliä ${pankkitili} ei ole tilikartassa.`);

    const lue = syote.tiliote;
    const tapahtumat = lue.tapahtumat.map(tapahtumaksi);
    const kuittitiedostot = syote.kuitit ?? [];
    // Kuittilähteen "tiedosto" on tässä kuitin nimi: työkalu ei tunne polkuja.
    const kuittilahteet: Kuittilahde[] = kuittitiedostot.flatMap((k) =>
      k.kuitti ? [{ tiedosto: k.nimi, kuitti: k.kuitti as Kuitti }] : [],
    );
    const tyolista = await muodostaTyolista(
      client,
      {
        tapahtumat,
        ...(lue.kausi ? { kausi: lue.kausi } : {}),
        ...(lue.alkusaldo !== undefined ? { alkusaldo: lue.alkusaldo as Cents } : {}),
      },
      kuittilahteet,
      { pankkitili, chart, saannot, asetukset: init.asetukset },
    );

    const summa = tapahtumat.reduce((s, t) => s + t.maara, 0);
    const saldot =
      lue.alkusaldo !== undefined && lue.loppusaldo !== undefined
        ? {
            alkusaldo: raha(lue.alkusaldo as Cents),
            loppusaldo: raha(lue.loppusaldo as Cents),
            tapahtumienSumma: raha(summa as Cents),
            tasmaa: summa === lue.loppusaldo - lue.alkusaldo,
            erotus: raha((lue.loppusaldo - lue.alkusaldo - summa) as Cents),
          }
        : null;
    const kirjanpito =
      lue.kausi && lue.alkusaldo !== undefined && tyolista.kirjanpidonAlkusaldo !== undefined
        ? {
            pvm: siirraPaivia(lue.kausi.alkaa, -1),
            saldo: raha(tyolista.kirjanpidonAlkusaldo),
            tasmaa: tyolista.kirjanpidonAlkusaldo === lue.alkusaldo,
            erotus: raha((lue.alkusaldo - tyolista.kirjanpidonAlkusaldo) as Cents),
            selitys:
              tyolista.kirjanpidonAlkusaldo === lue.alkusaldo
                ? null
                : saldoeronSelitys(
                    siirraPaivia(lue.kausi.alkaa, -1),
                    lue.alkusaldo as Cents,
                    tyolista.kirjanpidonAlkusaldo,
                  ),
          }
        : null;

    const rivit = await Promise.all(
      tyolista.rivit.map(async (r, i) =>
        riviTulokseksi(
          r,
          i + 1,
          chart,
          r.kirjattuTosite !== undefined
            ? (await client.haeLiitteet(r.kirjattuTosite)).length
            : null,
        ),
      ),
    );
    const valinnat = syote.rivit && new Map(syote.rivit.map((v) => [v.nro, v]));
    const tuntematon = syote.rivit?.find((v) => v.nro > rivit.length);
    if (tuntematon) throw new TyokaluVirhe('SYOTE', `Tiliotteella ei ole riviä ${tuntematon.nro}.`);

    // Tositteet rakennetaan ennen ensimmäistäkään kirjoitusta: esikatselu näyttää saman tilin ja
    // alv:n, joilla luonnos tehdään.
    const kirja: Kirja = {
      chart,
      asetukset: tyolistanTositeAsetukset(pankkitili, saannot, init.asetukset),
      kumppanit: await client.haeKumppanit(),
      alvVelvollinen: (pvm) => onkoAlvVelvollinen(init.asetukset, pvm),
    };
    const tositteet = new Map<number, TositeSyote>();
    for (const [i, rivi] of tyolista.rivit.entries()) {
      const tulos = rivit[i] as RiviTulos;
      const valinta = valinnat?.get(tulos.nro);
      if (tulos.tosite !== null || (!valinta && !rivi.valittu)) continue;
      const luodaan = !valinnat || valinta !== undefined;
      try {
        const { syote: tosite, kirjaus, huomautus } = rivinTosite(rivi, valinta, kirja);
        tulos.kirjaus = kirjaus;
        tulos.huomautus = huomautus;
        if (luodaan) tositteet.set(i, tosite);
      } catch (virhe) {
        if (luodaan) tulos.virhe = virhe instanceof Error ? virhe.message : String(virhe);
      }
    }
    const ilmanEhdotusta = rivit
      .filter((r) => r.kirjaus?.tilinLahde === 'oletus')
      .map((r) => r.nro);

    const luodut: number[] = [];
    let tilioteTosite: { tosite: number; uusi: boolean } | null = null;
    if (syote.luonnokset === true) {
      // Syötevirheet ennen ensimmäistäkään kirjoitusta.
      const tiedot = syote.tallennaTiliote
        ? tilioteTiedoiksi(
            {
              ...(lue.kausi ? { kausi: lue.kausi } : {}),
              ...(lue.alkusaldo !== undefined ? { alkusaldo: lue.alkusaldo as Cents } : {}),
              ...(lue.loppusaldo !== undefined ? { loppusaldo: lue.loppusaldo as Cents } : {}),
            },
            pankkitili,
            lue.iban,
          )
        : null;
      if (syote.tallennaTiliote) {
        if (!tiedot)
          throw new TyokaluVirhe(
            'SYOTE',
            'Tiliotteella ei ole kautta, joten sitä ei voi tallentaa.',
          );
        puraTiedosto(syote.tallennaTiliote, TILIOTTEEN_TYYPIT);
      }

      /** Liittää rivin kuitin tositteelle; virhe jää riville, tosite pysyy. */
      const liitaKuitti = async (tulos: RiviTulos, tosite: number): Promise<void> => {
        const tiedosto = kuittitiedostot.find((k) => k.nimi === tulos.kuitti?.nimi);
        if (!tiedosto) return;
        try {
          await liitaTavut(client, tosite, tiedosto, puraTiedosto(tiedosto), env);
          tulos.kuittiLiitetty = true;
        } catch (virhe) {
          tulos.virhe = `Kuitti jäi liittämättä: ${virhe instanceof Error ? virhe.message : String(virhe)}`;
        }
      };

      for (const [i, rivi] of tyolista.rivit.entries()) {
        const tulos = rivit[i] as RiviTulos;
        const valinta = valinnat?.get(tulos.nro);
        if (valinnat && !valinta) continue;
        if (tulos.tosite !== null) {
          if (tulos.liitteita === 0 && tulos.kuitti) {
            await liitaKuitti(tulos, tulos.tosite);
            if (tulos.kuittiLiitetty && rivi.kirjattuLuonnos)
              tulos.huomautus = await alvJaiPois(client, tulos.tosite, rivi, kirja);
          } else if (valinta)
            tulos.virhe = rivi.kirjattuLuonnos
              ? `Rivistä on jo luonnos (tosite ${tulos.tosite}). Muuta sitä tai poista se ensin.`
              : `Rivi on jo kirjattu (tosite ${tulos.tosite}).`;
          continue;
        }
        const syoteTosite = tositteet.get(i);
        if (!syoteTosite) continue;
        let id: number;
        try {
          // Agenttirajapinta luo vain luonnoksia, vaikka moottorin muunto muuttuisi.
          id = (await client.luoTosite({ ...syoteTosite, tila: TositeTila.LUONNOS })).id;
        } catch (virhe) {
          tulos.virhe = virhe instanceof Error ? virhe.message : String(virhe);
          continue;
        }
        tulos.luonnos = id;
        luodut.push(id);
        await liitaKuitti(tulos, id);
      }

      if (syote.tallennaTiliote && tiedot)
        tilioteTosite = await tallennaTiliote(client, tiedot, syote.tallennaTiliote, env);
    }

    const lukumaarat: Record<RivinTila, number> = {
      joKirjattu: 0,
      luonnosOlemassa: 0,
      valmis: 0,
      nimitasmays: 0,
      kuittiPuuttuu: 0,
      omaPaaoma: 0,
    };
    for (const r of rivit) lukumaarat[r.tila] += 1;

    return {
      pankkitili: { numero: pankkitili, nimi: tiliNimi(chart, pankkitili) },
      muoto: lue.muoto ?? null,
      kausi: lue.kausi ?? null,
      saldot,
      kirjanpito,
      lukumaarat,
      rivit,
      ilmanEhdotusta,
      // Omistajan siirroilla ei ole kuittia, ei myöskään sen jälkeen kun ne on kirjattu.
      ilmanKuittia: rivit
        .filter(
          (r) =>
            r.kuitti === null &&
            !r.liitteita &&
            r.tila !== 'omaPaaoma' &&
            !onkoOmistajanLiike(r.nimi, saannot.omistajanNimet),
        )
        .map((r) => r.nro),
      kuititIlmanTapahtumaa: [
        ...tyolista.kuititIlmanTapahtumaa.map((k) => ({
          nimi: k.tiedosto,
          myyja: k.kuitti.myyja ?? null,
          pvm: k.kuitti.pvm ?? null,
          summaSentit: k.kuitti.bruttoSumma ?? null,
          valuutta: k.kuitti.valuutta,
          syy: 'eiTapahtumaa',
        })),
        ...kuittitiedostot
          .filter((k) => !k.kuitti)
          .map((k) => ({
            nimi: k.nimi,
            myyja: null,
            pvm: null,
            summaSentit: null,
            valuutta: null,
            syy: k.lukuvirhe ?? 'Kuittia ei voitu lukea.',
          })),
        ...(syote.lukematta ?? []).map((k) => ({
          nimi: k.nimi,
          myyja: null,
          pvm: null,
          summaSentit: null,
          valuutta: null,
          syy: k.syy,
        })),
      ],
      luonnokset: syote.luonnokset === true ? luodut : null,
      tilioteTosite,
    };
  },
});
