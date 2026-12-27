import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

/** SQLite-kirjan lokitiedostojen päätteet; tiedostot ovat kirjan vieressä. */
export const SISARUKSET = ['-wal', '-shm'];

/**
 * Onko polussa jotain. Vain ENOENT tarkoittaa "ei ole": muu virhe (hiekkalaatikon EPERM, EACCES…)
 * tulkitaan varatuksi, jottei tarkistus päästä kirjoittamaan tiedoston päälle, jota se ei nähnyt.
 */
export async function onOlemassa(polku: string): Promise<boolean> {
  return stat(polku).then(
    () => true,
    (virhe: NodeJS.ErrnoException) => virhe.code !== 'ENOENT',
  );
}

/**
 * Polun kanoninen muoto symlinkit ratkaistuina. Olemattomalle tiedostolle ratkaistaan kansio
 * (esim. `/var` → `/private/var`); jos sekään ei onnistu, käytetään pelkkää resolvea.
 */
async function kanoninen(polku: string): Promise<string> {
  try {
    return await realpath(polku);
  } catch {
    try {
      return join(await realpath(dirname(polku)), basename(polku));
    } catch {
      return resolve(polku);
    }
  }
}

export async function samaTiedosto(a: string, b: string): Promise<boolean> {
  return (await kanoninen(a)) === (await kanoninen(b));
}

/**
 * Kieltäytyy kohteesta, joka on avoin kirja tai jossa (tai jonka vieressä `-wal`/`-shm`) on jo
 * tiedosto: SQLite-päätiedoston korvaaminen elävien sisarusten vieressä rikkoisi kirjan.
 * `toiminto` on virheviestin tekijä.
 */
export async function varmistaVapaaKohde(
  kohde: string,
  avoin: string | null,
  toiminto: 'Tuonti' | 'Kirjanpidon luonti',
): Promise<void> {
  if (avoin !== null && (await samaTiedosto(avoin, kohde))) {
    throw new Error(
      `Kirja ${kohde} on parhaillaan auki. ${toiminto} ei kirjoita avoimen kirjan päälle; valitse uusi tiedostonimi.`,
    );
  }
  for (const polku of [kohde, ...SISARUKSET.map((p) => kohde + p)]) {
    if (await onOlemassa(polku)) {
      throw new Error(
        `Kohteessa ${kohde} on jo kirja tai sen SQLite-tiedosto (${basename(polku)}), tai sitä ei voitu tarkistaa. ${toiminto} ei korvaa olemassa olevaa kirjaa; valitse uusi tiedostonimi.`,
      );
    }
  }
}

/**
 * Tallennusdialogin ehdotus: `<perus>.penni` tai ensimmäinen vapaa `<perus>-2.penni`, `-3`…
 * kansiossa `kansio`. Jos vapaata ei löydy (tai kansiota ei saa tutkia, MAS), ehdotus on perusnimi;
 * varsinainen tarkistus on aina `varmistaVapaaKohde`.
 */
export async function ehdotaVapaataPolkua(kansio: string, perus: string): Promise<string> {
  for (let n = 1; n < 100; n++) {
    const polku = join(kansio, `${perus}${n === 1 ? '' : `-${n}`}.penni`);
    const varattu = await Promise.all([polku, ...SISARUKSET.map((p) => polku + p)].map(onOlemassa));
    if (!varattu.includes(true)) return polku;
  }
  return join(kansio, `${perus}.penni`);
}
