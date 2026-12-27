import type { TiliData } from '../accounts/tili.js';
import type { Liite, LiiteMeta } from '../liitteet/liite.js';
import type { Kumppani, UusiKumppani } from '../partners/kumppani.js';
import { TositeTila } from '../vouchers/enums.js';
import type { IsoDate } from '../vouchers/types.js';
import {
  type Asetukset,
  type InitBundle,
  type InitPatch,
  ResourceError,
  type Storage,
  type StoredTosite,
  type Tilikausi,
} from './storage.js';

export async function haeInit(storage: Storage): Promise<InitBundle> {
  return storage.getInit();
}

export async function paivitaInit(storage: Storage, patch: InitPatch): Promise<void> {
  await storage.patchInit(patch);
}

export async function putTili(storage: Storage, numero: number, data: TiliData): Promise<void> {
  await storage.putTili(numero, data);
}

/** Keskeneräiset (luonnokset, saapuneet, mallipohjat) — ne eivät näy listViennitissä. */
async function keskeneraiset(storage: Storage): Promise<StoredTosite[]> {
  const listat = await Promise.all(
    (['luonnos', 'saapuneet', 'malli'] as const).map((bucket) => storage.listTositteet({ bucket })),
  );
  return listat.flat();
}

/** Poista tilikartan rivi. Tiliä, jolla on vientejä (myös luonnoksessa), ei voi poistaa
 *  (TILILLA_VIENTEJA): kirjaukset jäisivät ilman tiliä. Otsikko ei kanna vientejä. Lehtitilin (taso 0) budjettirivit poistetaan kaikilta tilikausilta
 *  (Kitsas Budjetti.tili ON DELETE CASCADE, sqlite/luo.sql:49), jottei budjettiin jää riviä,
 *  jota budjettisivu ei näytä eikä tallennus hyväksy. */
export async function poistaTili(storage: Storage, numero: number, taso = 0): Promise<void> {
  if (taso === 0) {
    const onVienteja =
      (await storage.listViennit({ tili: numero })).length > 0 ||
      (await keskeneraiset(storage)).some((t) => t.viennit.some((v) => v.tili === numero));
    if (onVienteja)
      throw new ResourceError(
        'TILILLA_VIENTEJA',
        `Tilillä ${numero} on vientejä, joten sitä ei voi poistaa`,
      );
  }
  await storage.deleteTili(numero, taso);
  if (taso !== 0) return;
  for (const kausi of await storage.getTilikaudet()) {
    const rivit = await storage.getBudjetti(kausi.alkaa);
    if (rivit.some((r) => r.tili === numero))
      await storage.putBudjetti(
        kausi.alkaa,
        rivit.filter((r) => r.tili !== numero),
      );
  }
}

export async function haeTilikaudet(storage: Storage): Promise<Tilikausi[]> {
  return storage.getTilikaudet();
}

export async function putTilikausi(
  storage: Storage,
  alkaa: IsoDate,
  kausi: Tilikausi,
): Promise<void> {
  await storage.putTilikausi(alkaa, kausi);
}

/** Poista tilikausi ja sen budjetti (budjetti on tilikauden tietoa; samalle päivälle myöhemmin
 *  luotu kausi alkaa tyhjällä budjetilla). Lukittua kautta (PVMLUKITTU) tai kautta, jolla on
 *  tositteita (TILIKAUDELLA_TOSITTEITA, myös luonnokset), ei voi poistaa. */
export async function poistaTilikausi(storage: Storage, alkaa: IsoDate): Promise<void> {
  const kausi = (await storage.getTilikaudet()).find((k) => k.alkaa === alkaa);
  if (kausi) {
    const { TilitPaatetty } = await storage.getAsetukset();
    if (TilitPaatetty && kausi.alkaa <= TilitPaatetty)
      throw new ResourceError('PVMLUKITTU', 'Lukittua tilikautta ei voi poistaa');
    const osuu = (pvm: IsoDate) => pvm >= kausi.alkaa && pvm <= kausi.loppuu;
    const rajaus = { alkupvm: kausi.alkaa, loppupvm: kausi.loppuu };
    const onTositteita =
      (await storage.listTositteet({ bucket: 'kirjanpidossa', ...rajaus })).length > 0 ||
      (await storage.listViennit(rajaus)).length > 0 ||
      (await keskeneraiset(storage)).some(
        (t) =>
          t.tila !== TositeTila.MALLIPOHJA && (osuu(t.pvm) || t.viennit.some((v) => osuu(v.pvm))),
      );
    if (onTositteita)
      throw new ResourceError(
        'TILIKAUDELLA_TOSITTEITA',
        'Tilikaudella on tositteita, joten sitä ei voi poistaa',
      );
  }
  await storage.deleteTilikausi(alkaa);
  await storage.putBudjetti(alkaa, []);
}

export async function haeKumppanit(storage: Storage): Promise<Kumppani[]> {
  return storage.getKumppanit();
}

export async function tallennaKumppani(
  storage: Storage,
  kumppani: UusiKumppani,
): Promise<Kumppani> {
  return storage.saveKumppani(kumppani);
}

export async function poistaKumppani(storage: Storage, id: number): Promise<void> {
  await storage.deleteKumppani(id);
}

export async function haeLiitteet(storage: Storage, tosite: number): Promise<LiiteMeta[]> {
  return storage.getLiitteet(tosite);
}

export async function haeLiite(storage: Storage, id: number): Promise<Liite | null> {
  return storage.getLiite(id);
}

export async function haeAsetukset(storage: Storage): Promise<Asetukset> {
  return storage.getAsetukset();
}

export async function paivitaAsetukset(storage: Storage, patch: Asetukset): Promise<void> {
  await storage.patchAsetukset(patch);
}
