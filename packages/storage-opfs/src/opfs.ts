import type {
  Asetukset,
  AuditCtx,
  AuditEntry,
  BudjettiRivi,
  InitBundle,
  InitPatch,
  IsoDate,
  Kohdennus,
  Kumppani,
  Liite,
  LiiteMeta,
  OdotettuTila,
  SaldoQuery,
  Storage,
  StoredTosite,
  TallennusValinnat,
  Tili,
  TiliData,
  Tilikausi,
  Toisto,
  Tosite,
  TositeFilter,
  TositeVienti,
  TunnisteVaraus,
  Tuote,
  UusiKohdennus,
  UusiKumppani,
  UusiLiite,
  UusiToisto,
  UusiTuote,
  Vakioviite,
} from '@penni/engine';
import type { Cents } from '@penni/euro';
import type { SqliteCoreSeed } from '@penni/storage-sqlite-core';

interface Pyynto {
  id: number;
  metodi: string;
  args: unknown[];
}
type Vastaus = { id: number; ok: true; arvo: unknown } | { id: number; ok: false; virhe: string };

/** OPFS-pohjainen Storage + close + nollaa (velhon uudelleensiemennys). */
export interface OpfsStorage extends Storage {
  close(): Promise<void>;
  /** Pudota ja rakenna kanta uudelleen annetulla siemenellä (velhon "Luo kirjanpito"). */
  nollaa(siemen: SqliteCoreSeed): Promise<void>;
}

export async function createOpfsStorage(
  nimi: string,
  siemen?: SqliteCoreSeed,
): Promise<OpfsStorage> {
  const worker = new Worker(new URL('./opfs-worker.js', import.meta.url), { type: 'module' });

  let seq = 0;
  const odottavat = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  worker.addEventListener('message', (ev: MessageEvent<Vastaus>) => {
    const p = odottavat.get(ev.data.id);
    if (!p) return;
    odottavat.delete(ev.data.id);
    if (ev.data.ok) p.resolve(ev.data.arvo);
    else p.reject(new Error(ev.data.virhe));
  });

  const kutsu = <T>(metodi: string, ...args: unknown[]): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = ++seq;
      odottavat.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, metodi, args } satisfies Pyynto);
    });

  await kutsu<void>('__init', nimi, siemen);

  return {
    getTosite: (id: number) => kutsu<StoredTosite | null>('getTosite', id),
    listTositteet: (filter: TositeFilter) => kutsu<StoredTosite[]>('listTositteet', filter),
    listViennit: (filter: { alkupvm?: IsoDate; loppupvm?: IsoDate; tili?: number }) =>
      kutsu<TositeVienti[]>('listViennit', filter),
    saveTosite: (t: Tosite & { id?: number }, audit: AuditCtx, valinnat?: TallennusValinnat) =>
      kutsu<StoredTosite>('saveTosite', t, audit, valinnat),
    patchTositeTila: (
      id: number,
      tila: number,
      tunniste: number | TunnisteVaraus,
      audit: AuditCtx,
      data: unknown,
      odotettu?: OdotettuTila,
    ) => kutsu<StoredTosite>('patchTositeTila', id, tila, tunniste, audit, data, odotettu),
    softDeleteTosite: (id: number, audit: AuditCtx, odotettu?: OdotettuTila) =>
      kutsu<void>('softDeleteTosite', id, audit, odotettu),
    maxTunniste: (alkaa: IsoDate, loppuu: IsoDate, sarja: string | null) =>
      kutsu<number>('maxTunniste', alkaa, loppuu, sarja),
    querySaldot: async (q: SaldoQuery) => {
      const parit = await kutsu<[number, Cents][]>('querySaldot', q);
      return new Map<number, Cents>(parit);
    },
    queryErat: async (q: { saldopvm?: IsoDate }) => {
      const parit = await kutsu<[number, Cents][]>('queryErat', q);
      return new Map<number, Cents>(parit);
    },
    getLoki: (tositeId: number) => kutsu<AuditEntry[]>('getLoki', tositeId),
    tuoLoki: (merkinnat: AuditEntry[]) => kutsu<void>('tuoLoki', merkinnat),
    getChart: () => kutsu<Tili[]>('getChart'),
    getTilikaudet: () => kutsu<Tilikausi[]>('getTilikaudet'),
    getAsetukset: () => kutsu<Asetukset>('getAsetukset'),
    getInit: () => kutsu<InitBundle>('getInit'),
    putTili: (numero: number, data: TiliData) => kutsu<void>('putTili', numero, data),
    deleteTili: (numero: number, taso?: number) => kutsu<void>('deleteTili', numero, taso),
    putTilikausi: (alkaa: IsoDate, kausi: Tilikausi) => kutsu<void>('putTilikausi', alkaa, kausi),
    deleteTilikausi: (alkaa: IsoDate) => kutsu<void>('deleteTilikausi', alkaa),
    patchAsetukset: (patch: Asetukset) => kutsu<void>('patchAsetukset', patch),
    patchInit: (patch: InitPatch) => kutsu<void>('patchInit', patch),
    getKumppanit: () => kutsu<Kumppani[]>('getKumppanit'),
    saveKumppani: (kumppani: UusiKumppani) => kutsu<Kumppani>('saveKumppani', kumppani),
    deleteKumppani: (id: number) => kutsu<void>('deleteKumppani', id),
    getKohdennukset: () => kutsu<Kohdennus[]>('getKohdennukset'),
    saveKohdennus: (k: UusiKohdennus) => kutsu<Kohdennus>('saveKohdennus', k),
    deleteKohdennus: (id: number) => kutsu<void>('deleteKohdennus', id),
    laskeKohdennustenKaytto: async () => {
      const parit = await kutsu<[number, number][]>('laskeKohdennustenKaytto');
      return new Map<number, number>(parit);
    },
    getBudjetti: (tilikausi: IsoDate) => kutsu<BudjettiRivi[]>('getBudjetti', tilikausi),
    putBudjetti: (tilikausi: IsoDate, rivit: BudjettiRivi[]) =>
      kutsu<void>('putBudjetti', tilikausi, rivit),
    getTuotteet: () => kutsu<Tuote[]>('getTuotteet'),
    saveTuote: (tuote: UusiTuote) => kutsu<Tuote>('saveTuote', tuote),
    deleteTuote: (id: number) => kutsu<void>('deleteTuote', id),
    getVakioviitteet: () => kutsu<Vakioviite[]>('getVakioviitteet'),
    saveVakioviite: (viite: Vakioviite) => kutsu<Vakioviite>('saveVakioviite', viite),
    deleteVakioviite: (viite: string) => kutsu<void>('deleteVakioviite', viite),
    getToistot: () => kutsu<Toisto[]>('getToistot'),
    saveToisto: (toisto: UusiToisto) => kutsu<Toisto>('saveToisto', toisto),
    deleteToisto: (id: number) => kutsu<void>('deleteToisto', id),
    laskeLiitteet: async () => {
      const parit = await kutsu<[number, number][]>('laskeLiitteet');
      return new Map<number, number>(parit);
    },
    getLiitteet: (tosite: number) => kutsu<LiiteMeta[]>('getLiitteet', tosite),
    getLiite: (id: number) => kutsu<Liite | null>('getLiite', id),
    saveLiite: (liite: UusiLiite) => kutsu<LiiteMeta>('saveLiite', liite),
    deleteLiite: (id: number) => kutsu<void>('deleteLiite', id),
    nollaa: (s: SqliteCoreSeed) => kutsu<void>('__nollaa', s),
    close: async () => {
      await kutsu<void>('__close');
      worker.terminate();
    },
  };
}
