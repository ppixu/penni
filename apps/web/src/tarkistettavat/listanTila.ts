import type { KpClient } from '@penni/asiakas';
import type { Cents } from '@penni/euro';

/**
 * Kirjattavien listan tila, joka säilyy luonnoksen katsomisen ajan: käyttäjän omat valinnat ja
 * rivi, jolla hän oli. Elää kirjan asiakkaan mukana, sillä tunnukset kuuluvat yhteen kirjaan;
 * sivun uudelleenlataus palauttaa oletukset.
 */
export interface ListanTila {
  /** Käyttäjän muuttamat valinnat id:llä; muut rivit seuraavat arviota. */
  valinnat: ReadonlyMap<number, boolean>;
  /** Luonnokset, joille lisättiin erisummainen kuitti, ja luonnoksen summa silloin. */
  eriSumma: ReadonlyMap<number, Cents>;
  /** Rivi, jolla viimeksi oltiin. Paikka auttaa, kun itse rivi on jo kirjattu. */
  kohdalla: { id: number; paikka: number } | null;
}

const tilat = new WeakMap<KpClient, ListanTila>();

export function lueListanTila(client: KpClient): ListanTila {
  return tilat.get(client) ?? { valinnat: new Map(), eriSumma: new Map(), kohdalla: null };
}

export function tallennaListanTila(client: KpClient, muutos: Partial<ListanTila>): void {
  tilat.set(client, { ...lueListanTila(client), ...muutos });
}
