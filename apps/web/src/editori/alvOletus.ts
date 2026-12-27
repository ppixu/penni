import { veroTyyppi } from '@penni/engine';

export { tilinAlvOletus } from '@penni/engine';

/**
 * Rivin syöttöperuste alv-koodille. Käänteisen verovelvollisuuden koodeilla (yhteisöhankinnat
 * 24/25, rakennuspalveluosto 26, palveluostot EU:n ulkopuolelta 29) syötetty summa on aina
 * veroton ostohinta: vero lisätään sekä alv-velaksi että -saatavaksi, eikä se sisälly
 * maksettuun summaan (vrt. tiliote/kuittiTosite.ts). Muilla koodeilla summa on brutto.
 */
export function bruttoSyottoKoodille(alvKoodi: number): boolean {
  return !(veroTyyppi(alvKoodi)?.kaanteinen ?? false);
}
