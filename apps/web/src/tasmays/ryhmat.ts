import {
  type MenotiliSaanto,
  type TilinLahde,
  type TyolistaRivi,
  type TyolistaTila,
  rivinTili,
} from '@penni/engine';

/** Näytön ryhmä: työlistan tila, mutta jo tehdyistä riveistä luonnokset ovat omanaan. */
export type Ryhma = TyolistaTila | 'luonnos';

/** Työlistan ryhmät näyttöjärjestyksessä otsikkoineen (työlistan logiikka: @penni/engine). */
export const RYHMAT: { ryhma: Ryhma; otsikko: string }[] = [
  { ryhma: 'nimitasmays', otsikko: 'Summa ei täsmää' },
  { ryhma: 'kuittiPuuttuu', otsikko: 'Kuitti puuttuu' },
  { ryhma: 'valmis', otsikko: 'Valmiina kirjattavaksi' },
  { ryhma: 'luonnos', otsikko: 'Luonnos tehty' },
  { ryhma: 'joKirjattu', otsikko: 'Jo kirjattu' },
  { ryhma: 'omaPaaoma', otsikko: 'Oma pääoma' },
];

/** "Jo kirjattu" vain kirjanpidossa olevalle tositteelle; luonnos on "Luonnos tehty". */
export function rivinRyhma(rivi: TyolistaRivi): Ryhma {
  return rivi.tila === 'joKirjattu' && rivi.kirjattuLuonnos ? 'luonnos' : rivi.tila;
}

/** Tilin lähde rivillä muutamalla sanalla. */
export const LAHTEEN_TEKSTI: Record<TilinLahde, string> = {
  historia: 'historiasta',
  saanto: 'sääntö',
  omistaja: 'omistaja',
  alvvelka: 'alv-velka',
  vakioviite: 'vakioviite',
  kuitti: 'kuitti',
  valittu: 'valittu',
};

/** Rivi sellaisena kuin se näytetään ja kirjataan: tili ratkaistuna ja sen lähde. */
export interface NaytettavaRivi extends TyolistaRivi {
  tilinLahde?: TilinLahde;
}

/**
 * Ratkaisee rivin tilin (valinta, ehdotus tai myyjäsääntö) näytettäväksi. Luonnos tehdään
 * tästä rivistä, joten se saa aina näytetyn tilin. Rivi ilman tiliä ei ole koskaan valittu:
 * moottorin oletustiliä ei käytetä hiljaa. Jo kirjatulle riville sääntöjä ei sovelleta.
 */
export function naytettavaRivi(
  rivi: TyolistaRivi,
  menotiliSaannot: readonly MenotiliSaanto[],
): NaytettavaRivi {
  const tili = rivinTili(rivi, rivi.tila === 'joKirjattu' ? [] : menotiliSaannot);
  return tili ? { ...rivi, tili: tili.tili, tilinLahde: tili.lahde } : { ...rivi, valittu: false };
}
