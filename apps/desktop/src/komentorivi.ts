/**
 * Komentorivikäyttö samasta binääristä: `Penni mcp --kirja …` palvelee tekoälyä ja
 * `Penni perustiedot --kirja …` ajaa yhden komennon ilman ikkunaa.
 *
 * Palauttaa argumentit komentosanasta alkaen tai null, kun kyse on tavallisesta käynnistyksestä.
 * Vain ensimmäinen argumentti ratkaisee ja sen on oltava pelkkä sana: Finder ja Launch Services
 * voivat antaa argumentteja (`-psn_…`, Chromiumin valitsimet, tiedostopolku), jotka eivät ole
 * komentoja. Että sana on tunnettu komento, tarkistaa kutsuja (`onkoKomento`). App Storen koonti
 * on hiekkalaatikossa eikä pääse kirjaan ilman ikkunassa annettua lupaa, joten siinä tätä ei ole.
 */
export function komentorivinArgumentit(
  argv: readonly string[],
  { kehitys, mas }: { kehitys: boolean; mas: boolean },
): string[] | null {
  if (mas) return null;
  // Kehityksessä argv on [electron, skripti, …], paketissa [Penni, …].
  const argumentit = argv.slice(kehitys ? 2 : 1);
  return /^[a-z]+(-[a-z]+)*$/.test(argumentit[0] ?? '') ? argumentit : null;
}
