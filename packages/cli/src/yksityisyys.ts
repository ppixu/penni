import type { KpClient } from '@penni/asiakas';
import {
  type Asetukset,
  type InitBundle,
  type ListattuTosite,
  Luonne,
  type StoredTosite,
  type TositeBucket,
  TositeTyyppi,
  type TositeVienti,
  lataaKartta,
  onko,
  nimi as tilinNimi,
} from '@penni/engine';
import type { Cents } from '@penni/euro';
import { ASETUS, luePalkkatilit } from '@penni/palkat';
import { type Tyokalu, type TyokaluEnv, TyokaluVirhe } from '@penni/tyokalut';

/**
 * MCP-palvelimen ja komentorivin oletussuoja: tekoälylle ei näytetä yksittäisiä palkkatositteita, tiliotteen
 * palkkarivejä eikä työntekijöiden ja yksityisasiakkaiden nimiä. Palkkojen yhteissummat näkyvät
 * saldoissa ja raporteissa, joita työ vaatii; yhden työntekijän yrityksessä summa on hänen palkkansa.
 *
 * Kaikki työkalut kulkevat `suoritaSuojattuna`-funktion kautta, eikä yksikään työkalu tiedä siitä:
 *
 * - lukutyökalu saa asiakkaan, joka peittää tiedot jo lähteessä ja tuntee vain läpikäydyt metodit
 *   (uusi työkalu, joka käyttää muuta metodia, epäonnistuu eikä vuoda)
 * - kirjoittava työkalu saa oikean asiakkaan, jottei peitetty teksti päädy kirjaan; sen tulos
 *   peitetään jälkikäteen
 *
 * Palkkatosite on Palkka-tyyppinen tosite tai mikä tahansa tosite, jolla on vienti palkkatilillä.
 * Nimet ovat palkkarekisterin ja palkka-ajojen henkilöt sekä asiakkaat, joilla ei ole Y-tunnusta
 * eikä yritysmuotoa nimessä. Tunnistus on paras yritys nimien ja tilien perusteella, ei tae. Saldoja, raportteja ja alv-laskelmaa ei rajata.
 */

export const PALKKA_PIILOSSA = '[palkkatiedot piilotettu]';
export const NIMI_PIILOSSA = '[nimi piilotettu]';
const MERKKI = 'piilotettu]';

const HUOMAUTUS =
  'Osa tiedoista on piilotettu: yksittäiset palkkatositteet ja tiliotteen palkkarivit sekä ' +
  'työntekijöiden ja yksityisasiakkaiden nimet. Palkkojen yhteissummat näkyvät silti raporteissa ' +
  'ja saldoissa. Kerro tämä käyttäjälle, jos se vaikuttaa vastaukseen. Käyttäjä voi sallia ' +
  'piilotetut tiedot Pennin Tekoäly-sivulla (valinta --palkat).';

const LOKEROT: TositeBucket[] = ['kirjanpidossa', 'luonnos', 'saapuneet', 'malli', 'poistetut'];

/**
 * Palkkaan viittaava sana tilin nimessä, tiliotteen rivillä tai kuitin nimessä; `palkkio` ja
 * `palkinto` jäävät pois (esim. korttien palkkiot).
 */
const PALKKASANA = /palk(?!kio|in)|kokouspalkkio|lomaraha|luontoise|luontoisetu|tilinauha/i;

const YRITYSMUOTO =
  /(^|[\s,.])(oyj?|abp?|ry|rf|ky|kb|ay|osk|tmi|t:mi|säätiö|sr|as oy|gmbh|ag|ltd|limited|llc|inc|corp|plc|bv|b\.v|sa|srl|sarl|aps|a\/s|as|oü|ou|uab|sia)(?=$|[\s,.])/i;

const KIRJAIMET: Record<string, string> = { ä: '[äa]', ö: '[öo]', å: '[åa]' };

/**
 * Nimen osa taivutettuna: "Meikäläiselle", "Virtasen", "Lindqvistille". Astevaihtelu (Matti:
 * Matille) jää tunnistamatta. Yksinään sukunimen -n ja -a jäävät pois: "Salon Autohuolto" ei ole
 * työntekijä Salo.
 */
function taivutettuna(osa: string, yksin: boolean): string {
  const ulkopaikka = 'll[eaä]|lt[aä]';
  if (/.nen$/.test(osa)) return `${osa.slice(0, -3)}(?:nen|s(?:en|t[aä]|e(?:${ulkopaikka})))`;
  const paate = yksin ? ulkopaikka : `${ulkopaikka}|n|t?[aä]`;
  return `${osa}(?:[aeiouyäö]?(?:${paate}))?`;
}

/** Nimen kirjoitustavat hakulausekkeena: "Matti Meikäläinen", "MEIKALAINEN, MATTI"… */
function nimenMuodot(nimi: string): string[] {
  const osat = nimi
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((o) => o !== '');
  if (osat.length === 0) return [];
  const kierrot = osat.map((_, i) => [...osat.slice(i), ...osat.slice(0, i)]);
  const [eka, vika] = [osat[0] as string, osat[osat.length - 1] as string];
  const muodot = osat.length > 2 ? [...kierrot, [eka, vika], [vika, eka]] : kierrot;
  return muodot.map((m) =>
    m
      .map((o) => o.replace(/[äöå]/g, (k) => KIRJAIMET[k] as string))
      .map((o) => taivutettuna(o, osat.length === 1))
      .join('[^\\p{L}\\p{N}]+'),
  );
}

function nimihaku(nimet: Iterable<string>): RegExp | null {
  const muodot = [...new Set([...nimet].flatMap(nimenMuodot))].sort((a, b) => b.length - a.length);
  if (muodot.length === 0) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${muodot.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}

function peitaNimet(teksti: string, haku: RegExp | null): string {
  if (!haku) return teksti;
  // Macin tiedostonimissä ääkköset ovat kahtena merkkinä (NFD).
  return teksti.normalize('NFC').replace(haku, NIMI_PIILOSSA);
}

const osuu = (teksti: unknown, haku: RegExp | null): boolean =>
  typeof teksti === 'string' && peitaNimet(teksti, haku) !== teksti.normalize('NFC');

/** Onko kyse palkasta? Yhteinen sääntö tiliotteen riveille ja kuiteille. */
const onPalkkateksti = (tekstit: readonly unknown[], nimet: RegExp | null): boolean =>
  tekstit.some((t) => typeof t === 'string' && (PALKKASANA.test(t) || osuu(t, nimet)));

/**
 * Sukunimet yksin. Kokonaisena sanana sukunimi kattaa myös muodot "M. Meikäläinen" ja
 * "Meikäläinen M", ja kaksoisnimestä kelpaa kumpikin osa.
 */
const sukunimet = (nimet: readonly string[]): string[] =>
  nimet.flatMap((n) => {
    const sukunimi = n.trim().split(/\s+/).pop() ?? '';
    return [sukunimi, ...sukunimi.split('-')];
  });

/** Palkkarekisterin nimet. Lukukelvoton rekisteri pysäyttää: muuten nimet vuotaisivat hiljaa. */
function tyontekijoidenNimet(asetukset: Asetukset): string[] {
  const raaka = asetukset[ASETUS.tyontekijat];
  if (raaka === undefined || raaka.trim() === '') return [];
  try {
    return (JSON.parse(raaka) as { nimi: string }[]).map((t) => {
      if (typeof t.nimi !== 'string') throw new Error('nimi puuttuu');
      return t.nimi;
    });
  } catch {
    throw new TyokaluVirhe(
      'YKSITYISYYS',
      'Työntekijöiden tietoja ei voitu lukea, joten niitä ei voi piilottaa. Tarkista Palkat-sivu Pennissä.',
    );
  }
}

function palkkatilit(init: InitBundle): Set<number> {
  const tilit = new Set(
    lataaKartta(init.tilit)
      .filter((t) => PALKKASANA.test(tilinNimi(t)))
      .map((t) => t.numero),
  );
  try {
    // Pankkitiliä (MP) ei käytetä, joten sen oletuksella ei ole väliä.
    const { PA, LK, LU, LV } = luePalkkatilit(init.asetukset, 1);
    for (const tili of [PA, LK, LU, LV]) tilit.add(tili);
  } catch {
    // Virheellinen palkkatilit-asetus: tilit tunnistetaan nimestä.
  }
  return tilit;
}

interface Salaisuudet {
  onPalkkaa(
    t: Pick<StoredTosite, 'id' | 'tyyppi' | 'viennit' | 'palkka' | 'otsikko' | 'viite'>,
  ): boolean;
  palkkatilit: ReadonlySet<number>;
  /** Työntekijöiden nimet. */
  tyontekijat: RegExp | null;
  /** Työntekijöiden sukunimet yksinkin: lähteville maksuille ja kuittitiedostoille. */
  sukunimet: RegExp | null;
  /** Pankki- ja käteistilit: vienti kreditiin on lähtevä maksu. */
  rahatilit: ReadonlySet<number>;
  /** Kaikki tekstistä peitettävät nimet. */
  nimet: RegExp | null;
  /** Yksityisasiakkaat (kumppanin id → nimi). */
  asiakkaat: ReadonlyMap<number, string>;
}

async function keraaSalaisuudet(client: KpClient): Promise<Salaisuudet> {
  const [init, kumppanit, ...lokerot] = await Promise.all([
    client.haeInit(),
    client.haeKumppanit(),
    ...LOKEROT.map((bucket) => client.listaaTositteet({ bucket })),
  ]);
  const tositteet = lokerot.flat();
  const myynninKumppanit = new Set(
    tositteet
      .filter((t) => t.tyyppi >= TositeTyyppi.TULO && t.tyyppi < TositeTyyppi.SIIRTO)
      .map((t) => t.kumppani),
  );
  const asiakkaat = new Map(
    kumppanit
      .filter((k) => myynninKumppanit.has(k.id) && !k.alvtunnus && !YRITYSMUOTO.test(k.nimi))
      .map((k) => [k.id, k.nimi]),
  );
  const tyontekijat = [
    ...tyontekijoidenNimet(init.asetukset),
    ...tositteet.flatMap((t) => t.palkka?.henkilot.map((h) => h.nimi) ?? []),
  ];
  const tilit = palkkatilit(init);
  const maksunNimet = nimihaku([...tyontekijat, ...sukunimet(tyontekijat)]);
  const rahatilit = new Set(
    lataaKartta(init.tilit)
      .filter((t) => onko(t.luonne, Luonne.RAHAVARAT))
      .map((t) => t.numero),
  );
  const onMaksu = (t: Pick<StoredTosite, 'viennit'>): boolean =>
    t.viennit.some((v) => v.kredit > 0 && rahatilit.has(v.tili));
  // Kuitin nimi voi olla ainoa vihje: tilinauha maksussa, jonka otsikko ei kerro palkasta.
  const palkkaliite = new Set<number>();
  for (const t of tositteet)
    if (t.liitteita > 0 && onMaksu(t)) {
      const liitteet = await client.haeLiitteet(t.id);
      if (
        onPalkkateksti(
          liitteet.map((l) => l.nimi),
          maksunNimet,
        )
      )
        palkkaliite.add(t.id);
    }
  return {
    palkkatilit: tilit,
    rahatilit,
    onPalkkaa: (t) =>
      t.tyyppi === TositeTyyppi.PALKKA ||
      t.palkka !== undefined ||
      t.viennit.some((v) => tilit.has(v.tili)) ||
      // Maksu, jonka tiliotteen rivi olisi piilossa, on piilossa myös kirjattuna väärälle tilille.
      palkkaliite.has(t.id) ||
      (onMaksu(t) &&
        onPalkkateksti([t.otsikko, t.viite, ...t.viennit.map((v) => v.selite)], maksunNimet)),
    tyontekijat: nimihaku(tyontekijat),
    sukunimet: maksunNimet,
    // Yksisanainen asiakasnimi peitetään vain asiakkaan omilta tositteilta: se voi olla tavallinen sana.
    nimet: nimihaku([
      ...tyontekijat,
      ...[...asiakkaat.values()].filter((n) => /\p{L}\P{L}+\p{L}/u.test(n)),
    ]),
    asiakkaat,
  };
}

/** Palkkatositteesta jää päivä, numero ja tilit. Sentti kertoo vain puolen; tulos peittää sen. */
function peitaPalkkatosite<T extends StoredTosite>(t: T): T {
  const { id, pvm, tyyppi, tila, sarja, tunniste } = t;
  const viennit: TositeVienti[] = t.viennit.map((v) => ({
    tili: v.tili,
    pvm: v.pvm,
    debet: (v.debet > 0 ? 1 : 0) as Cents,
    kredit: (v.kredit > 0 ? 1 : 0) as Cents,
    alvKoodi: 0,
    alvProsentti: 0,
    selite: PALKKA_PIILOSSA,
  }));
  const peitetty = { id, pvm, tyyppi, tila, sarja, tunniste, otsikko: PALKKA_PIILOSSA, viennit };
  const { liitteita } = t as Partial<ListattuTosite>;
  return { ...peitetty, ...(liitteita !== undefined ? { liitteita } : {}) } as unknown as T;
}

function peitaTosite<T extends StoredTosite>(t: T, s: Salaisuudet): T {
  if (s.onPalkkaa(t)) return peitaPalkkatosite(t);
  const oma = t.kumppani !== undefined ? s.asiakkaat.get(t.kumppani) : undefined;
  const omaHaku = oma !== undefined ? nimihaku([oma]) : null;
  const peita = (teksti: string) => [s.nimet, omaHaku].reduce(peitaNimet, teksti);
  return {
    ...t,
    ...(t.otsikko !== undefined ? { otsikko: peita(t.otsikko) } : {}),
    viennit: t.viennit.map((v) => (v.selite !== undefined ? { ...v, selite: peita(v.selite) } : v)),
  };
}

const ilmanPalkka = (asetukset: Asetukset): Asetukset =>
  Object.fromEntries(Object.entries(asetukset).filter(([avain]) => !avain.startsWith('Palkat')));

/** Lukutyökalujen asiakas: vain nämä metodit, ja jokainen palauttaa peitetyt tiedot. */
function suojattuClient(client: KpClient, s: Salaisuudet): KpClient {
  const onPalkkaliite = async (tosite: number): Promise<boolean> => {
    const t = await client.haeTosite(tosite);
    return t !== null && s.onPalkkaa(t);
  };
  const metodit: Partial<KpClient> = {
    haeTilikaudet: () => client.haeTilikaudet(),
    haeSaldot: (p) => client.haeSaldot(p),
    laadiRaportti: (p) => client.laadiRaportti(p),
    haeAlvLaskelma: (p) => client.haeAlvLaskelma(p),
    haeAsetukset: async () => ilmanPalkka(await client.haeAsetukset()),
    haeInit: async () => {
      const init = await client.haeInit();
      return { ...init, asetukset: ilmanPalkka(init.asetukset) };
    },
    haeKumppanit: async () =>
      (await client.haeKumppanit()).map((k) => ({
        id: k.id,
        nimi: s.asiakkaat.has(k.id) ? NIMI_PIILOSSA : peitaNimet(k.nimi, s.nimet),
      })),
    listaaTositteet: async (f) => (await client.listaaTositteet(f)).map((t) => peitaTosite(t, s)),
    haeTosite: async (id) => {
      const t = await client.haeTosite(id);
      return t && peitaTosite(t, s);
    },
    haeLiitteet: async (tosite) => {
      const palkkaa = await onPalkkaliite(tosite);
      return (await client.haeLiitteet(tosite)).map((l) => ({
        ...l,
        nimi:
          palkkaa || onPalkkateksti([l.nimi], s.sukunimet)
            ? PALKKA_PIILOSSA
            : peitaNimet(l.nimi, s.nimet),
      }));
    },
    haeLiite: async (id) => {
      const l = await client.haeLiite(id);
      if (!l) return null;
      const palkkaa = (await onPalkkaliite(l.tosite)) || onPalkkateksti([l.nimi], s.sukunimet);
      return {
        ...l,
        nimi: palkkaa ? PALKKA_PIILOSSA : peitaNimet(l.nimi, s.nimet),
        // Työkalut tarvitsevat vain koon.
        ...(palkkaa ? { data: new Uint8Array(l.data.length) } : {}),
      };
    },
  };
  return new Proxy(metodit, {
    get(kohde, avain) {
      const metodi = kohde[avain as keyof KpClient];
      if (metodi === undefined)
        throw new TyokaluVirhe(
          'YKSITYISYYS',
          `Tietoa ei voi hakea, kun palkkatositteet ja nimet on piilotettu (${String(avain)}).`,
        );
      return metodi;
    },
  }) as KpClient;
}

type Olio = Record<string, unknown>;

const RAHAKENTAT = ['debet', 'kredit', 'debetSumma', 'summa', 'maara', 'haku'];

/** Tuloksen läpikäynti: nimet pois kaikista teksteistä, rahat pois peitetyiltä palkkariveiltä. */
function peitaTulos(arvo: unknown, nimet: RegExp | null): unknown {
  if (typeof arvo === 'string') return peitaNimet(arvo, nimet);
  if (Array.isArray(arvo)) return arvo.map((a) => peitaTulos(a, nimet));
  if (typeof arvo !== 'object' || arvo === null) return arvo;
  const olio = Object.fromEntries(
    Object.entries(arvo).map(([avain, a]) => [avain, peitaTulos(a, nimet)]),
  );
  if ([olio.otsikko, olio.selite, olio.nimi].includes(PALKKA_PIILOSSA))
    for (const avain of RAHAKENTAT) if (avain in olio) olio[avain] = null;
  // Peitetyn nimen omat sanat eivät ole hakusanoja (puuttuvat_kuitit).
  if (Array.isArray(olio.sanat))
    olio.sanat = olio.sanat.filter((s) => s !== 'nimi' && s !== 'piilotettu');
  return olio;
}

/** Tarkistuksesta vain tulos: saldoista ja erotuksista palkan saisi takaisin vähennyslaskulla. */
const vainTasmays = (tarkistus: unknown): unknown =>
  tarkistus ? { tasmaa: (tarkistus as Olio).tasmaa } : tarkistus;

/**
 * Tiliotteen palkkarivi: kirjattu palkkatosite, ehdotettu palkkatili tai saajana työntekijä.
 * Pankki kirjoittaa saajan vapaasti, joten lähtevällä rivillä riittää sukunimi: mieluummin
 * peitetään samanniminen toimittaja kuin näytetään palkka.
 */
async function peitaTiliote(client: KpClient, tulos: Olio, s: Salaisuudet): Promise<Olio> {
  let palkkarivi = false;
  const rivit = await Promise.all(
    (tulos.rivit as Olio[]).map(async (rivi) => {
      const ehdotus = rivi.ehdotus as Olio | null;
      const kirjaus = rivi.kirjaus as Olio | null;
      const kuitti = rivi.kuitti as Olio | null;
      const id = (rivi.tosite ?? rivi.luonnos) as number | null;
      const tosite = id === null ? null : await client.haeTosite(id);
      const lahteva = (rivi.maara as { sentit: number }).sentit < 0;
      const haku = lahteva ? s.sukunimet : s.tyontekijat;
      const palkkaa =
        (tosite !== null && s.onPalkkaa(tosite)) ||
        (ehdotus !== null && s.palkkatilit.has(ehdotus.tili as number)) ||
        // Myyjäsäännön tili näkyy vain tässä.
        (kirjaus !== null && s.palkkatilit.has(kirjaus.tili as number)) ||
        onPalkkateksti([rivi.nimi, rivi.viite, ehdotus?.otsikko, kuitti?.nimi], haku);
      if (!palkkaa) return rivi;
      palkkarivi = true;
      return {
        ...rivi,
        nimi: PALKKA_PIILOSSA,
        viite: null,
        kuitti: kuitti && { ...kuitti, nimi: PALKKA_PIILOSSA },
        ehdotus: ehdotus && { ...ehdotus, otsikko: PALKKA_PIILOSSA },
        huomautus: null,
      };
    }),
  );
  // Palkkalaskelma voi olla samassa kansiossa kuittien kanssa.
  const ylijaaneet = (tulos.kuititIlmanTapahtumaa as Olio[]).map((k) =>
    onPalkkateksti([k.nimi, k.myyja], s.sukunimet)
      ? { ...k, nimi: PALKKA_PIILOSSA, myyja: null, summaSentit: null }
      : k,
  );
  return {
    ...tulos,
    rivit,
    kuititIlmanTapahtumaa: ylijaaneet,
    ...(palkkarivi
      ? { saldot: vainTasmays(tulos.saldot), kirjanpito: vainTasmays(tulos.kirjanpito) }
      : {}),
  };
}

/** Kirjoitus ei saa viedä peitettyä tekstiä kirjaan eikä koskea palkkatositteeseen. */
async function tarkistaKirjoitus(
  tyokalu: Tyokalu,
  client: KpClient,
  syote: unknown,
  s: Salaisuudet,
): Promise<void> {
  if (JSON.stringify(syote).includes(MERKKI))
    throw new TyokaluVirhe(
      'YKSITYISYYS',
      'Syötteessä on piilotetun tiedon paikkamerkki. Jätä kenttä pois: vanha otsikko säilyy, ja ' +
        'selite säilyy, kun viennin tili ja summa eivät muutu.',
    );
  const id = (syote as { id?: unknown } | null)?.id;
  if (!tyokalu.nimi.startsWith('luonnos_') || typeof id !== 'number') return;
  const tosite = await client.haeTosite(id);
  if (tosite && s.onPalkkaa(tosite))
    throw new TyokaluVirhe(
      'YKSITYISYYS',
      `Tosite ${id} on palkkatosite, ja sen tiedot on piilotettu. Muuta sitä Pennissä.`,
    );
}

/** Suorittaa työkalun niin, ettei tulos paljasta palkkoja eikä yksityishenkilöiden nimiä. */
export async function suoritaSuojattuna(
  tyokalu: Tyokalu,
  client: KpClient,
  syote: unknown,
  env: TyokaluEnv,
): Promise<unknown> {
  const s = await keraaSalaisuudet(client);
  let tulos: unknown;
  if (tyokalu.kirjoittava) {
    await tarkistaKirjoitus(tyokalu, client, syote, s);
    tulos = await tyokalu.suorita(client, syote, { ...env, onPiilotettu: (t) => s.onPalkkaa(t) });
    if (tyokalu.nimi === 'tiliote') tulos = await peitaTiliote(client, tulos as Olio, s);
    // Muokkaus palauttaa luonnoksen vanhan otsikon.
    const { otsikko } = tulos as Olio;
    if (typeof otsikko === 'string')
      tulos = { ...(tulos as Olio), otsikko: peitaNimet(otsikko, s.sukunimet) };
  } else {
    tulos = await tyokalu.suorita(suojattuClient(client, s), syote, env);
  }
  const peitetty = peitaTulos(tulos, s.nimet);
  return JSON.stringify(peitetty).includes(MERKKI)
    ? { ...(peitetty as Olio), piilotettu: HUOMAUTUS }
    : peitetty;
}
