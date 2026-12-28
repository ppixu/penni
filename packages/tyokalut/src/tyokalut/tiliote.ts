import type { KpClient } from '@penni/asiakas';
import {
  type KirjausEhdotus,
  type Kuitti,
  type Kuittilahde,
  type Tili,
  type TilioteTiedot,
  type Tilitapahtuma,
  type TositeAsetukset,
  type TositeSyote,
  TositeTila,
  TositeTyyppi,
  type TyolistaRivi,
  type TyolistaTila,
  lataaKartta,
  lueTasmaysSaannot,
  muodostaTyolista,
  onkoOmistajanLiike,
  riviTositteeksi,
  siirraPaivia,
  summaTasmaa,
  tasmayksenPankkitili,
  nimi as tilinNimi,
  tilioteTiedoiksi,
  tiliotteenOtsikko,
  tyolistanTositeAsetukset,
} from '@penni/engine';
import type { Cents } from '@penni/euro';
import { z } from 'zod/v4';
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

/** Kirjattavaksi valittu rivi; annetut kentät ohittavat ehdotuksen. */
export const rivivalintaSchema = z.object({
  nro: z.number().int().min(1),
  tili: z.number().int().optional(),
  alvKoodi: z.number().int().optional(),
  alvProsentti: z.number().optional(),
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

interface RiviTulos {
  nro: number;
  pvm: string;
  nimi: string;
  viite: string | null;
  maara: ReturnType<typeof raha>;
  tila: TyolistaTila;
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
  luonnos: number | null;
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
    tila: rivi.tila,
    kirjattu: rivi.tila === 'joKirjattu',
    kirjattuTunniste: rivi.kirjattuTunniste ?? null,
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
    luonnos: null,
    virhe: null,
  };
}

/**
 * Rivin tosite. Ilman valintaa sama kuin työpöydän täsmäytysnäkymässä. Valinnan tili tai alv
 * ohittaa ehdotuksen ja kuitin alv-erittelyn; vaihdettu tili ilman alv-koodia kirjataan ilman
 * alv:tä, jotta vanhan ehdotuksen alv ei periydy väärälle tilille.
 */
function rivinTosite(
  rivi: TyolistaRivi,
  valinta: Rivivalinta | undefined,
  chart: readonly Tili[],
  asetukset: TositeAsetukset,
): TositeSyote {
  if (valinta === undefined) return riviTositteeksi(rivi, chart, asetukset);
  let kirjattava = rivi;
  if (valinta.tili !== undefined || valinta.alvKoodi !== undefined) {
    const tili = valinta.tili ?? rivi.tili;
    if (tili === undefined)
      throw new TyokaluVirhe('SYOTE', 'Rivillä ei ole ehdotettua tiliä; anna myös tili.');
    if (tiliNimi(chart, tili) === null)
      throw new TyokaluVirhe('TILIPUUTTUU', `Tiliä ${tili} ei ole tilikartassa.`);
    if ((valinta.alvKoodi ?? 0) !== 0 && valinta.alvProsentti === undefined)
      throw new TyokaluVirhe('SYOTE', 'Anna alvProsentti, kun annat alvKoodin.');
    const vanha = rivi.ehdotus?.tili === tili ? rivi.ehdotus : undefined;
    const ehdotus: KirjausEhdotus = {
      peruste: 'nimi',
      ...vanha,
      tili,
      alvKoodi: valinta.alvKoodi ?? vanha?.alvKoodi ?? 0,
      alvProsentti:
        valinta.alvKoodi !== undefined ? (valinta.alvProsentti ?? 0) : (vanha?.alvProsentti ?? 0),
    };
    const { kuitti: _kuitti, ...ilmanKuittia } = rivi;
    kirjattava = { ...ilmanKuittia, tili, ehdotus };
  }
  const tosite = riviTositteeksi(kirjattava, chart, asetukset);
  return valinta.otsikko !== undefined ? { ...tosite, otsikko: valinta.otsikko } : tosite;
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
  kuvaus:
    'Täsmäyttää luetun pankin tiliotteen kirjanpitoon. Syötteet: tiliote (kausi, alkusaldo, ' +
    'loppusaldo ja tapahtumat sentteinä), tili (valinnainen pankkitilin numero; oletus kirjan ' +
    'täsmäytyksen pankkitili) ja luonnokset (valinnainen; true luo kirjaamattomista riveistä ' +
    'luonnostositteet). Palauttaa saldotarkistukset (tapahtumien summa = loppusaldo − ' +
    'alkusaldo; tiliotteen alkusaldo = kirjanpidon pankkisaldo kautta edeltävänä päivänä) ja ' +
    'jokaisesta tapahtumasta tilan: joKirjattu (sama summa kirjattu pankkitilille ±2 päivää; ' +
    'kirjattuTunniste kertoo tositteen), kuittiPuuttuu tai omaPaaoma, sekä kirjaushistorian ' +
    'ehdotuksen (tili, alvKoodi, alvProsentti, otsikko). Luonnokset luodaan kuten työpöydän ' +
    'täsmäytysnäkymässä: kirjaamattomat rivit omaa pääomaa lukuun ottamatta, ehdotuksen tilillä ' +
    'ja alv-koodilla. Rivi, jolla ei ole ehdotusta eikä kirjan myyjäsääntöä, saa tässä työkalussa ' +
    'tilikartan oletustilin (näkymä vaatii siihen tilin valinnan), joten anna sille tili kentässä ' +
    'rivit; luotujen luonnosten id:t palautetaan riveillä. rivit (valinnainen, vain ' +
    'luonnosten kanssa) rajaa luonnokset annettuihin riveihin (nro) — myös omaPaaoma-riveihin — ' +
    'ja korjaa ehdotuksen kentillä tili, alvKoodi, alvProsentti ja otsikko. kuitit (valinnainen) ' +
    'täsmäytetään riveihin summan, päivän ja myyjän perusteella; luonnosten kanssa kuitti ' +
    'liitetään uuteen luonnokseen tai jo kirjattuun tositteeseen, jolla ei ole liitettä. ' +
    'ilmanKuittia luettelee rivit, joilta kuitti puuttuu yhä, ja kuititIlmanTapahtumaa kuitit, ' +
    'joille ei löytynyt riviä. lukematta (valinnainen) on tiedostot, joista ei saatu kuittia ' +
    '(nimi, syy); ne tulevat samaan listaan. tallennaTiliote (valinnainen tiedosto, vain luonnosten kanssa) ' +
    'tallentaa tiliotteen luonnostositteeksi. Aja ensin ilman luonnoksia ja tarkista ehdotukset.',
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
    const luodut: number[] = [];
    let tilioteTosite: { tosite: number; uusi: boolean } | null = null;
    if (syote.luonnokset === true) {
      const asetukset = tyolistanTositeAsetukset(pankkitili, saannot);
      const valinnat = syote.rivit && new Map(syote.rivit.map((v) => [v.nro, v]));
      const tuntematon = syote.rivit?.find((v) => v.nro > rivit.length);
      if (tuntematon)
        throw new TyokaluVirhe('SYOTE', `Tiliotteella ei ole riviä ${tuntematon.nro}.`);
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
          if (tulos.liitteita === 0 && tulos.kuitti) await liitaKuitti(tulos, tulos.tosite);
          else if (valinta) tulos.virhe = `Rivi on jo kirjattu (tosite ${tulos.tosite}).`;
          continue;
        }
        if (!valinta && !rivi.valittu) continue;
        let id: number;
        try {
          const syoteTosite = rivinTosite(rivi, valinta, chart, asetukset);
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

    const lukumaarat: Record<TyolistaTila, number> = {
      joKirjattu: 0,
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
