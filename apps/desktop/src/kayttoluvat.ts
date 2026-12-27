import type { Session } from 'electron';

/** Ainoa käyttölupa, jota sovellus tarvitsee: alv-ilmoituksen lukujen kopiointi leikepöydälle. */
const SALLITUT: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

/**
 * Rajaa sivun käyttöluvat. Electron myöntää oletuksena kaiken (kamera, mikrofoni, sijainti,
 * ilmoitukset, leikepöydän luku…). Tässä sallitaan vain sovelluksen tarvitsema lupa ja vain
 * avoimen kirjan omalle sivulle.
 */
export function rajaaKayttoluvat(
  istunto: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>,
  annaOsoite: () => string | null | undefined,
): void {
  const sallittu = (lupa: string, pyytaja: string): boolean =>
    SALLITUT.has(lupa) && URL.canParse(pyytaja) && new URL(pyytaja).origin === annaOsoite();
  istunto.setPermissionRequestHandler((_sivu, lupa, vastaa, tiedot) =>
    vastaa(sallittu(lupa, tiedot.requestingUrl)),
  );
  istunto.setPermissionCheckHandler((_sivu, lupa, alkupera) => sallittu(lupa, alkupera));
}
