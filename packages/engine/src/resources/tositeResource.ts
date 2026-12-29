import { tositteenAlkupera } from '../alv/alkupera.js';
import { normalisoiMerkkaukset } from '../kohdennukset/kohdennus.js';
import type { Liite, LiiteMeta, UusiLiite } from '../liitteet/liite.js';
import { liitteenTarkiste } from '../liitteet/tiiviste.js';
import { etsiKumppaniNimella } from '../partners/kumppaninTunnistus.js';
import { tarkasta, voiValmistua } from '../validation/tarkasta.js';
import { TositeTila, TositeTyyppi, onKirjanpidossa } from '../vouchers/enums.js';
import type { IsoDate, Tosite, TositeRivi, TositeVienti } from '../vouchers/types.js';
import { rakennaValidointiKonteksti } from './context.js';
import { pitaakoNumeroUusiksi, tilikausiPaivalle } from './numbering.js';
import {
  type AuditCtx,
  type ListattuTosite,
  type ResourceEnv,
  ResourceError,
  type Storage,
  type StoredTosite,
  type TallennusValinnat,
  type Tilikausi,
  type TositeFilter,
  type TositteenLokero,
  type TunnisteVaraus,
} from './storage.js';

/** Kauden lukituksen rajapäivä (TilitPaatetty) tai null (mirroring context.ts). */
async function haeLukitusraja(storage: Storage): Promise<IsoDate | null> {
  const asetukset = await storage.getAsetukset();
  return (asetukset.TilitPaatetty as IsoDate | undefined) ?? null;
}

/**
 * Estä KIRJATUN (tila >= 100) tositteen poisto/demotointi/uudelleenpäiväys, jos sen
 * TALLENNETTU päivä TAI jokin sen tallennettu vienti osuu lukittuun kauteen
 * (pvm <= TilitPaatetty). Vientipäivä on kirjanpidon (saldot/raportit) tosiasiallinen
 * peruste, ja tarkasta lippaa PVMLUKITTU:n vientikohtaisesti — joten pelkkä tositepäivä
 * jättäisi aukon (kausirajan yli kirjattu tosite). Suora päivävertailu, EI tarkasta-ajoa.
 * Luonnokset (tila < 100) eivät ole kirjoilla, joten niitä ei suojata.
 */
function tarkistaEiLukittu(vanha: StoredTosite | null, lukitusraja: IsoDate | null): void {
  if (vanha === null || !onKirjanpidossa(vanha.tila) || lukitusraja === null) return;
  const osuuLukkoon = vanha.pvm <= lukitusraja || vanha.viennit.some((v) => v.pvm <= lukitusraja);
  if (osuuLukkoon) {
    throw new ResourceError('PVMLUKITTU', 'Tosite osuu lukittuun tilikauteen');
  }
}

/**
 * Estä kirjatun tositteen poisto, demotointi ja alv:n muuttaminen, kun sen alv on jo ilmoitetulla
 * kaudella: muuten kirjanpito ei enää vastaisi annettua ilmoitusta. Sama sääntö kuin tallennuksen
 * PVMALV-tarkastuksessa, joka näkee vain tositteen uuden sisällön. Alv-tilityksen saa poistaa:
 * se avaa kauden uudelleen.
 */
async function tarkistaAlvAvoin(
  storage: Storage,
  vanha: StoredTosite | null,
  env: ResourceEnv,
): Promise<void> {
  if (vanha === null || !onKirjanpidossa(vanha.tila) || vanha.tyyppi === TositeTyyppi.ALVLASKELMA)
    return;
  const alvilliset = vanha.viennit.filter((v) => v.alvKoodi !== 0);
  if (alvilliset.length === 0) return;
  const { onkoAlvIlmoitettu } = await rakennaValidointiKonteksti(storage, env);
  if (alvilliset.some((v) => onkoAlvIlmoitettu(v.pvm)))
    throw new ResourceError('PVMALV', 'Tositteen alv-kausi on lukittu, eikä tositetta voi muuttaa');
}

/**
 * Tallennus ei ota kirjattua tositetta pois kirjanpidosta eikä palauta poistettua. Sellainen syöte
 * tulee vanhentuneesta näkymästä (toinen ikkuna ehti kirjata tai poistaa), ja se jättäisi
 * numerosarjaan aukon. Tila vaihdetaan muutaTositteenTila-kutsulla.
 */
function tarkistaEiVanhentunut(vanha: StoredTosite | null, tila: number): void {
  if (vanha === null) return;
  if (vanha.tila === TositeTila.POISTETTU && tila !== TositeTila.POISTETTU)
    throw new ResourceError('MUUTTUNUT', 'Tosite on poistettu, joten muutoksia ei voi tallentaa.');
  if (onKirjanpidossa(vanha.tila) && !onKirjanpidossa(tila))
    throw new ResourceError(
      'MUUTTUNUT',
      'Tosite on jo kirjattu, joten sitä ei voi tallentaa luonnoksena. Avaa tosite uudelleen.',
    );
}

/** Numeroinnin ja lukituksen kannalta olennaiset kentät — näitä verrataan kirjoitettaessa. */
function lokero(t: StoredTosite | null): TositteenLokero | null {
  return t && { tila: t.tila, tunniste: t.tunniste, pvm: t.pvm, sarja: t.sarja };
}

/** Lokirivin aika ja tekijä pyynnön ympäristöstä. */
function auditTiedot(env: ResourceEnv): AuditCtx {
  return {
    aika: env.aika,
    ...(env.userId !== undefined ? { userId: env.userId } : {}),
    ...(env.lahde !== undefined ? { lahde: env.lahde } : {}),
  };
}

/** Merkkauslista kanoniseen muotoon (nouseva, uniikki; tyhjä => avain pois). Ilman avainta palauttaa
 *  saman olion, muuten kopion — syötettä ei muuteta. */
function merkkauksetNormalisoitu<T extends TositeVienti | TositeRivi>(x: T): T {
  if (!('merkkaukset' in x)) return x;
  const { merkkaukset, ...muut } = x;
  const m = normalisoiMerkkaukset(merkkaukset);
  return (m ? { ...muut, merkkaukset: m } : muut) as T;
}

export async function haeTosite(storage: Storage, id: number): Promise<StoredTosite | null> {
  return storage.getTosite(id);
}

/**
 * Tositelista + liitemäärä ja alkuperä (kotimaa/EU/muu) per tosite. Kiinteä määrä kyselyitä
 * listan koosta riippumatta: liitteet yhdellä COUNT-kyselyllä, kumppanit kerralla.
 */
export async function listaaTositteet(
  storage: Storage,
  filter: TositeFilter,
): Promise<ListattuTosite[]> {
  const [tositteet, liitteita, kumppanit] = await Promise.all([
    storage.listTositteet(filter),
    storage.laskeLiitteet(),
    storage.getKumppanit(),
  ]);
  const maat = new Map(kumppanit.map((k) => [k.id, k.maa]));
  return tositteet.map((t) => {
    const alkupera = tositteenAlkupera(
      t.viennit,
      t.kumppani !== undefined ? maat.get(t.kumppani) : undefined,
    );
    return { ...t, liitteita: liitteita.get(t.id) ?? 0, ...(alkupera ? { alkupera } : {}) };
  });
}

export type TositeSyote = Omit<Tosite, 'tila' | 'tunniste'> & {
  id?: number;
  tila?: number;
  /** Ohitetaan: numeron antaa aina moottori (tuonti kirjoittaa numerot suoraan saveTositteella). */
  tunniste?: number;
};

/** Numeron varaus lokerosta (tilikausi, sarja), johon päivä osuu; ilman tilikautta EITILIKAUTTA. */
function tunnisteVaraus(
  kaudet: readonly Tilikausi[],
  pvm: IsoDate,
  sarja: string,
  mieluiten: number | undefined,
): TunnisteVaraus {
  const kausi = tilikausiPaivalle(kaudet, pvm);
  if (!kausi) throw new ResourceError('EITILIKAUTTA', `Päivälle ${pvm} ei ole avointa tilikautta`);
  return {
    alkaa: kausi.alkaa,
    loppuu: kausi.loppuu,
    sarja: sarja === '' ? null : sarja,
    ...(mieluiten ? { mieluiten } : {}),
  };
}

export async function tallennaTosite(
  storage: Storage,
  syote: TositeSyote,
  env: ResourceEnv,
  valinnat: Pick<TallennusValinnat, 'laskunumero' | 'kertaHyvitys'> = {},
): Promise<StoredTosite> {
  const tila = syote.tila ?? TositeTila.KIRJANPIDOSSA;
  const sarja = syote.sarja ?? '';
  const kaudet = await storage.getTilikaudet();
  const vanha = syote.id !== undefined ? await storage.getTosite(syote.id) : null;
  const lukitusraja = await haeLukitusraja(storage);
  tarkistaEiLukittu(vanha, lukitusraja);
  tarkistaEiVanhentunut(vanha, tila);
  await tarkistaAlvAvoin(storage, vanha, env);

  // Numerointi (tositeroute.cpp:212-234): kirjattu tosite pitää numeronsa samassa lokerossa, muuten
  // numero varataan vasta tallennuksen transaktiossa. Syötteen numeroa ei koskaan käytetä.
  const samaLokero =
    vanha !== null &&
    !pitaakoNumeroUusiksi({
      vanhaPvm: vanha.pvm,
      vanhaSarja: vanha.sarja,
      uusiPvm: syote.pvm,
      uusiSarja: sarja,
      kaudet,
    });
  const vanhaTunniste = samaLokero ? vanha.tunniste : 0;
  const kirjataan = onKirjanpidossa(tila);
  const sailyy = vanha !== null && onKirjanpidossa(vanha.tila) && vanhaTunniste > 0;
  const tunniste = kirjataan && sailyy ? vanhaTunniste : 0;
  const varaus =
    kirjataan && !sailyy ? tunnisteVaraus(kaudet, syote.pvm, sarja, vanhaTunniste) : undefined;

  // Listan johdetut kentät (ListattuTosite: liitemäärä, alkuperä) eivät kuulu tositteeseen — pudota, jos listattu
  // rivi tallennetaan sellaisenaan takaisin (InProcessClient välittää olion koskemattomana).
  const {
    liitteita: _liitteita,
    alkupera: _alkupera,
    ...tositeKentat
  } = syote as TositeSyote & { liitteita?: unknown; alkupera?: unknown };
  const voucher: Tosite & { id?: number } = { ...tositeKentat, tila, tunniste, sarja };
  voucher.viennit = voucher.viennit.map(merkkauksetNormalisoitu);
  if (voucher.rivit) voucher.rivit = voucher.rivit.map(merkkauksetNormalisoitu);
  // Kumppaniton tosite (tiliote, kuitti, ruudukko) liitetään samannimiseen kumppaniin, jotta
  // kumppanin tositteet löytyvät myös Pennissä luoduista. Annettu kumppani säilyy aina.
  if (voucher.kumppani === undefined && voucher.otsikko) {
    const kumppani = etsiKumppaniNimella(voucher.otsikko, await storage.getKumppanit());
    if (kumppani) voucher.kumppani = kumppani.id;
  }

  // Validation gate.
  const ctx = await rakennaValidointiKonteksti(storage, env);
  const rikkeet = tarkasta(voucher, ctx);
  if (rikkeet.some((r) => r.code === 'PVMLUKITTU')) {
    throw new ResourceError('PVMLUKITTU', 'Tosite osuu lukittuun tilikauteen');
  }
  // Epätarkkaa summaa (esim. Infinity) ei voi tallentaa luonnokseenkaan: se muuttuisi kannassa.
  if (rikkeet.some((r) => r.code === 'SUMMAVIRHE')) {
    throw new ResourceError('EIVALMISTU', 'Tositteen summa on virheellinen: SUMMAVIRHE');
  }
  if (onKirjanpidossa(tila) && !voiValmistua(rikkeet)) {
    const estavat = rikkeet.filter((r) => r.severity === 'block').map((r) => r.code);
    throw new ResourceError('EIVALMISTU', `Tositetta ei voi kirjata: ${estavat.join(', ')}`);
  }

  return storage.saveTosite(voucher, auditTiedot(env), {
    ...valinnat,
    odotettu: { tosite: lokero(vanha), lukitusraja },
    ...(varaus ? { tunniste: varaus } : {}),
  });
}

export async function muutaTositteenTila(
  storage: Storage,
  id: number,
  tila: number,
  env: ResourceEnv,
): Promise<StoredTosite> {
  const vanha = await storage.getTosite(id);
  if (!vanha) throw new ResourceError('EITOSITETTA', `Tositetta ${id} ei ole`);
  const lukitusraja = await haeLukitusraja(storage);
  tarkistaEiLukittu(vanha, lukitusraja);
  if (!onKirjanpidossa(tila)) await tarkistaAlvAvoin(storage, vanha, env);

  // Kirjanpidossa oleva pitää numeronsa. Kirjanpidosta välillä pois otetun numero on voitu antaa
  // jo toiselle, joten se varataan uudelleen (sama numero, jos se on yhä vapaa).
  const tunniste =
    onKirjanpidossa(tila) && !(onKirjanpidossa(vanha.tila) && vanha.tunniste > 0)
      ? tunnisteVaraus(await storage.getTilikaudet(), vanha.pvm, vanha.sarja, vanha.tunniste)
      : vanha.tunniste;

  // Re-validate against the stored voucher before finalizing.
  if (onKirjanpidossa(tila)) {
    const ctx = await rakennaValidointiKonteksti(storage, env);
    const rikkeet = tarkasta({ ...vanha, tila }, ctx);
    if (rikkeet.some((r) => r.code === 'PVMLUKITTU'))
      throw new ResourceError('PVMLUKITTU', 'Tosite osuu lukittuun tilikauteen');
    if (!voiValmistua(rikkeet)) {
      const estavat = rikkeet.filter((r) => r.severity === 'block').map((r) => r.code);
      throw new ResourceError('EIVALMISTU', `Tositetta ei voi kirjata: ${estavat.join(', ')}`);
    }
  }

  return storage.patchTositeTila(
    id,
    tila,
    tunniste,
    auditTiedot(env),
    { tila },
    { tosite: lokero(vanha), lukitusraja },
  );
}

export async function poistaTosite(storage: Storage, id: number, env: ResourceEnv): Promise<void> {
  const vanha = await storage.getTosite(id);
  if (!vanha) throw new ResourceError('EITOSITETTA', `Tositetta ${id} ei ole`);
  const lukitusraja = await haeLukitusraja(storage);
  tarkistaEiLukittu(vanha, lukitusraja);
  await tarkistaAlvAvoin(storage, vanha, env);
  await storage.softDeleteTosite(id, auditTiedot(env), { tosite: lokero(vanha), lukitusraja });
}

/**
 * Liittää uuden liitteen (kuitti, lasku) tositteelle kirjattuna muutoksena — agenttirajapinnan
 * (CLI) polku. Sovelluksen oma liitelataus käyttää tallennaLiite-kutsua, jossa on sama
 * lukitustarkistus ja lokimerkintä; tämä on vain-lisäävä ja tarkistaa myös tositteen tilan:
 *
 * - Liitteen saa vain LUONNOKSELLE (tila 50) tai kirjatulle (tila >= 100) tositteelle, ja
 *   kirjatulle vain, jos se ei osu lukittuun kauteen (sama sääntö kuin poistossa/muokkauksessa:
 *   tositepäivä tai jokin vientipäivä <= TilitPaatetty -> PVMLUKITTU). Tositteen todisteen
 *   lisääminen ei muuta kirjanpitoa, mutta suljetun kauden aineisto on lopullinen.
 * - Lisäys kirjataan tositteen lokiin (Tositeloki) env.lahde-tiedolla: tositteen tila ja numero
 *   pysyvät ennallaan, ja lokirivin data on `{ liite: { id, nimi, tyyppi, sha } }` (vrt.
 *   muutaTositteenTila, jonka lokirivin data on `{ tila }`).
 *
 * Aina uusi liite: syötteen id ja roolinimi ohitetaan, jottei agentti voi korvata olemassa
 * olevaa liitettä.
 */
export async function lisaaLiite(
  storage: Storage,
  liite: UusiLiite,
  env: ResourceEnv,
): Promise<LiiteMeta> {
  const tosite = await storage.getTosite(liite.tosite);
  if (!tosite) throw new ResourceError('EITOSITETTA', `Tositetta ${liite.tosite} ei ole`);
  if (tosite.tila !== TositeTila.LUONNOS && !onKirjanpidossa(tosite.tila)) {
    throw new ResourceError(
      'LIITE_EI_SALLITTU',
      `Liitteen voi lisätä vain luonnokselle tai kirjatulle tositteelle (tositteen ${tosite.id} tila on ${tosite.tila})`,
    );
  }
  tarkistaEiLukittu(tosite, await haeLukitusraja(storage));

  const { id: _id, roolinimi: _rooli, ...uusi } = liite;
  const meta = await storage.saveLiite(await tarkisteella(uusi));
  await kirjaaLiiteloki(storage, tosite, env, { liite: lokinLiite(meta, meta.sha) });
  return meta;
}

/** Korvaa kutsujan ilmoittaman tarkisteen tavuista lasketulla. */
async function tarkisteella(liite: UusiLiite): Promise<UusiLiite> {
  const { sha: _ilmoitettu, ...muut } = liite;
  const sha = await liitteenTarkiste(liite.data);
  return sha === undefined ? muut : { ...muut, sha };
}

/** Liitteen tiedot lokirivillä (ei tavuja). `sha` on aina moottorin laskema, muuten null. */
function lokinLiite(l: LiiteMeta, sha: string | undefined) {
  return { id: l.id, nimi: l.nimi, tyyppi: l.tyyppi, sha: sha ?? null };
}

/** Kannasta poistuvan liitteen lokitiedot: tarkiste sen tavuista, ei tallennetusta kentästä. */
async function poistuvanTiedot(l: Liite) {
  return lokinLiite(l, await liitteenTarkiste(l.data));
}

/** Liitemuutos tositteen lokiin. Vain lokirivi: tositetta ei kirjoiteta, jottei samaan aikaan
 *  kirjattu tosite palaisi aiempaan tilaansa. */
async function kirjaaLiiteloki(
  storage: Storage,
  tosite: StoredTosite,
  env: ResourceEnv,
  data: unknown,
): Promise<void> {
  await storage.tuoLoki([{ ...auditTiedot(env), tosite: tosite.id, tila: tosite.tila, data }]);
}

/**
 * Sovelluksen liitelataus: uusi liite, tai id:llä / roolinimellä olemassa olevan korvaus. Lukitun
 * kauden kirjatun tositteen aineisto on lopullinen (PVMLUKITTU) — myös silloin, kun annettu id
 * kuuluu toisen, lukitun tositteen liitteelle. Muutos jää tositelokiin; korvatun liitteen tiedot
 * ovat lokirivin kentässä `korvattuLiite`.
 */
export async function tallennaLiite(
  storage: Storage,
  liite: UusiLiite,
  env: ResourceEnv,
): Promise<LiiteMeta> {
  const lukitusraja = await haeLukitusraja(storage);
  const tosite = await storage.getTosite(liite.tosite);
  tarkistaEiLukittu(tosite, lukitusraja);

  const korvattavanId =
    liite.id ??
    (liite.roolinimi
      ? (await storage.getLiitteet(liite.tosite)).find((l) => l.roolinimi === liite.roolinimi)?.id
      : undefined);
  const korvattava = korvattavanId !== undefined ? await storage.getLiite(korvattavanId) : null;
  const siirto = korvattava !== null && korvattava.tosite !== liite.tosite;
  const lahto = siirto ? await storage.getTosite(korvattava.tosite) : null;
  tarkistaEiLukittu(lahto, lukitusraja);
  const poistuva = korvattava ? await poistuvanTiedot(korvattava) : undefined;

  const meta = await storage.saveLiite(await tarkisteella(liite));
  if (lahto) await kirjaaLiiteloki(storage, lahto, env, { poistettuLiite: poistuva });
  if (tosite)
    await kirjaaLiiteloki(storage, tosite, env, {
      liite: lokinLiite(meta, meta.sha),
      ...(poistuva && !siirto ? { korvattuLiite: poistuva } : {}),
    });
  return meta;
}

/** Poistaa liitteen: lukitun kauden kirjatulta tositteelta ei (PVMLUKITTU); poisto jää lokiin. */
export async function poistaLiite(storage: Storage, id: number, env: ResourceEnv): Promise<void> {
  const liite = await storage.getLiite(id);
  const tosite = liite ? await storage.getTosite(liite.tosite) : null;
  tarkistaEiLukittu(tosite, await haeLukitusraja(storage));
  await storage.deleteLiite(id);
  if (liite && tosite)
    await kirjaaLiiteloki(storage, tosite, env, { poistettuLiite: await poistuvanTiedot(liite) });
}

export async function listaaViennit(
  storage: Storage,
  filter: { alkupvm?: IsoDate; loppupvm?: IsoDate; tili?: number },
): Promise<TositeVienti[]> {
  return storage.listViennit(filter);
}
