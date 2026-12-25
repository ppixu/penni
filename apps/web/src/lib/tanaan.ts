import type { IsoDate } from '@penni/engine';

/**
 * Sovelluksen "tänään" yhdestä paikasta: oletuspäivät, erääntyminen, alv-huomautukset ja kuluva
 * tilikausi. Demo kiinnittää päivän aineistoonsa sopivaksi (demo/kaynnistaDemo.tsx); muualla se
 * on aina oikea päivä. Aikaleimat (milloin jokin tallennettiin) otetaan yhä oikeasta kellosta.
 */
let kiinnitetty: IsoDate | null = null;

/** Kiinnitä sovelluksen päivä (vain demo ja testit); `null` palauttaa oikean päivän. */
export function kiinnitaTanaan(pvm: IsoDate | null): void {
  kiinnitetty = pvm;
}

/** Tämä päivä paikallisena ISO-päivänä (seuraa käyttäjän kalenteria, ei UTC:tä). */
export function paikallinenTanaan(): IsoDate {
  if (kiinnitetty !== null) return kiinnitetty;
  const nyt = new Date();
  return `${nyt.getFullYear()}-${String(nyt.getMonth() + 1).padStart(2, '0')}-${String(nyt.getDate()).padStart(2, '0')}`;
}

/** Kuluva vuosi samasta lähteestä. */
export function kuluvaVuosi(): number {
  return Number(paikallinenTanaan().slice(0, 4));
}
