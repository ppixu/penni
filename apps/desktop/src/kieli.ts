/**
 * Sovelluksen käyttöliittymäkieli: Chromium muotoilee mm. <input type=date> -kentät tällä.
 * Arvon pitää olla täsmälleen kielipaketin nimi (fi.lproj). Alueellista muotoa 'fi-FI' Chromium
 * ei tunne macOS:llä, vaan käyttää sen sijaan äänettömästi järjestelmän kieltä.
 */
export const SOVELLUKSEN_KIELI = 'fi';

/** Electronin `app`-olion osa, jota kielen asetus tarvitsee (testattavissa ilman Electronia). */
export interface KomentoriviSovellus {
  commandLine: { appendSwitch: (kytkin: string, arvo?: string) => void };
}

/**
 * Asettaa Chromiumin kieleksi suomen. Ilman tätä Chromium käyttää järjestelmän kieltä,
 * ja englanninkielisellä koneella päivämääräkentät näkyvät muodossa mm/dd/yyyy. Kutsuttava ennen `ready`-tapahtumaa.
 */
export function asetaSovelluksenKieli(sovellus: KomentoriviSovellus): void {
  sovellus.commandLine.appendSwitch('lang', SOVELLUKSEN_KIELI);
}
