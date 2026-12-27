import { ViiteTyyppi, viiteEralle } from '@penni/validator';
import {
  type LaskurinAsetukset,
  seuraavaVapaaLaskunumero,
} from '../laskutus/seuraavaLaskunumero.js';
import { onKirjanpidossa } from '../vouchers/enums.js';
import type { Tosite } from '../vouchers/types.js';
import {
  type OdotettuTila,
  ResourceError,
  type TallennusValinnat,
  type TositteenLokero,
  type TunnisteVaraus,
} from './storage.js';

/**
 * Tallennustransaktion sisällä luetut tiedot. Adapteri vain lukee ne ja luovuttaa päätöksen
 * tälle moduulille, joten numerointisääntö on sama kaikissa adaptereissa.
 */
export interface VarausTiedot {
  /** Tallennettava tosite sellaisena kuin se on nyt kannassa (toinen prosessi on voinut muuttaa). */
  tallessa: TositteenLokero | null;
  /** MAX(tunniste) lokeron kirjatuista tositteista. */
  suurinTunniste: number;
  /** Onko `mieluiten`-numero jollain muulla lokeron kirjatulla tositteella. */
  mieluinenVarattu: boolean;
}

/**
 * Tositenumero lokerosta (tilikausi, sarja). Jo kirjattu tosite pitää numeronsa samassa lokerossa;
 * kirjanpidosta välillä pois otettu saa vanhan numeronsa takaisin, jos se on yhä vapaa; muuten
 * seuraava numero ilman aukkoa.
 */
export function varattuTunniste(varaus: TunnisteVaraus, tiedot: VarausTiedot): number {
  const { tallessa } = tiedot;
  if (
    tallessa &&
    onKirjanpidossa(tallessa.tila) &&
    tallessa.tunniste > 0 &&
    tallessa.pvm >= varaus.alkaa &&
    tallessa.pvm <= varaus.loppuu &&
    (tallessa.sarja ?? '') === (varaus.sarja ?? '')
  )
    return tallessa.tunniste;
  if (varaus.mieluiten !== undefined && varaus.mieluiten > 0 && !tiedot.mieluinenVarattu)
    return varaus.mieluiten;
  return tiedot.suurinTunniste + 1;
}

/**
 * Hylkää kirjoituksen, jos tosite tai lukitusraja ei ole enää se, jota vasten moottori teki
 * tarkistuksensa. Kutsutaan kirjoitustransaktion sisällä, ennen kirjoituksia.
 */
export function tarkistaOdotettu(
  odotettu: OdotettuTila,
  tallessa: TositteenLokero | null,
  lukitusraja: string | null | undefined,
): void {
  const { tosite } = odotettu;
  const samaTosite =
    tosite === null || tallessa === null
      ? tosite === tallessa
      : tosite.tila === tallessa.tila &&
        tosite.tunniste === tallessa.tunniste &&
        tosite.pvm === tallessa.pvm &&
        (tosite.sarja ?? '') === (tallessa.sarja ?? '');
  if (!samaTosite || (odotettu.lukitusraja || null) !== (lukitusraja || null))
    throw new ResourceError(
      'MUUTTUNUT',
      'Tosite tai tilikauden lukitus muuttui tallennuksen aikana. Avaa tosite uudelleen ja yritä uudestaan.',
    );
}

/** Laskunumeron varaukseen tarvittavat tiedot transaktion sisältä. */
export interface LaskunumeroTiedot {
  asetukset: LaskurinAsetukset;
  /** Kaikkien laskutyyppisten tositteiden (210–219, myös poistettujen) laskunumerot. */
  kaytetyt: Iterable<unknown>;
}

/** Numeroi laskun (ja pyydettäessä viitteen) ja kertoo laskurin uuden arvon. */
export function numeroiLasku<T extends Tosite>(
  tosite: T,
  valinta: NonNullable<TallennusValinnat['laskunumero']>,
  tallessa: VarausTiedot['tallessa'],
  tiedot: LaskunumeroTiedot,
): { tosite: T; laskuri: string } {
  // Kaksi prosessia voi kirjata samaa luonnosta: toinen ei saa enää numeroida sitä uudelleen.
  if (tallessa && onKirjanpidossa(tallessa.tila))
    throw new ResourceError('EILUONNOS', 'Lasku on jo kirjattu');
  const numero = seuraavaVapaaLaskunumero(tiedot.asetukset, tiedot.kaytetyt);
  return {
    tosite: {
      ...tosite,
      numero: String(numero),
      ...(valinta.viite ? { viite: viiteEralle(ViiteTyyppi.LASKU, numero) } : {}),
    },
    laskuri: String(numero + 1),
  };
}

/** Hylkää saman laskun toisen hyvityksen. `samanTyyppiset` = kirjatut tositteet hyvityksen tyypillä. */
export function tarkistaKertahyvitys(
  tosite: Pick<Tosite, 'alkuperainenTosite'>,
  samanTyyppiset: Iterable<Pick<Tosite, 'alkuperainenTosite'>>,
): void {
  for (const t of samanTyyppiset)
    if (t.alkuperainenTosite !== undefined && t.alkuperainenTosite === tosite.alkuperainenTosite)
      throw new ResourceError('JOHYVITETTY', 'Lasku on jo hyvitetty');
}
