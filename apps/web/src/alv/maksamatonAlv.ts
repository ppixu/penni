import { Luonne, type StoredTosite, type Tili, onko } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { type AlvKausi, parsiIlmoitusOtsikko } from './alvKaudet.js';

/** Tilitystositteen maksettava = VEROVELKA-tilien viennit (kredit − debet); palautus on negatiivinen,
 *  ja ilman verovelkavientiä (vero = vähennys) 0. */
export function tilityksenMaksettava(
  tosite: Pick<StoredTosite, 'viennit'>,
  tilit: readonly Tili[],
): Cents {
  const velkatilit = new Set(
    tilit.filter((t) => onko(t.luonne, Luonne.VEROVELKA)).map((t) => t.numero),
  );
  return tosite.viennit
    .filter((v) => velkatilit.has(v.tili))
    .reduce((s, v) => s + v.kredit - v.debet, 0) as Cents;
}

/**
 * Viimeksi lukittu alv-kausi, jonka vero on vielä maksamatta: verovelkaa on jäljellä vähintään
 * kauden veron verran. null = maksettu, palautus tai ei lukittuja kausia.
 */
export function maksamatonAlv(
  tilitykset: readonly StoredTosite[],
  tilit: readonly Tili[],
  verovelka: Cents,
): { kausi: AlvKausi; maksettava: Cents } | null {
  let uusin: { kausi: AlvKausi; tosite: StoredTosite } | null = null;
  for (const tosite of tilitykset) {
    const kausi = tosite.otsikko === undefined ? null : parsiIlmoitusOtsikko(tosite.otsikko);
    if (kausi && (!uusin || kausi.loppupvm > uusin.kausi.loppupvm)) uusin = { kausi, tosite };
  }
  if (!uusin) return null;
  const maksettava = tilityksenMaksettava(uusin.tosite, tilit);
  return maksettava > 0 && verovelka >= maksettava ? { kausi: uusin.kausi, maksettava } : null;
}
