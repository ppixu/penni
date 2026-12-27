import { ResourceError } from '@penni/engine';

/** Sivun pyyntö OPFS-workerille. */
export interface Pyynto {
  id: number;
  metodi: string;
  args: unknown[];
}

/** Epäonnistuneen pyynnön vastaus; `koodi` on mukana, kun moottori hylkäsi pyynnön (ResourceError). */
export interface VirheVastaus {
  id: number;
  ok: false;
  virhe: string;
  koodi?: string;
}

export type Vastaus = { id: number; ok: true; arvo: unknown } | VirheVastaus;

/** Virhe postMessage-viestiksi: rakenteellinen kloonaus pudottaisi virheen luokan ja koodin. */
export function virheVastaus(id: number, e: unknown): VirheVastaus {
  return {
    id,
    ok: false,
    virhe: e instanceof Error ? e.message : String(e),
    ...(e instanceof ResourceError ? { koodi: e.code } : {}),
  };
}

/** Workerin virhevastaus takaisin virheeksi, jonka sivu tunnistaa koodista. */
export function virheVastauksesta(v: VirheVastaus): Error {
  return v.koodi === undefined ? new Error(v.virhe) : new ResourceError(v.koodi, v.virhe);
}
