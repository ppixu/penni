import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, lstat, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { McpMerkinta } from '@penni/tuonti/tekoaly';

export const VARMUUSKOPIO = 'claude_desktop_config.penni-varmuuskopio.json';

type Olio = Record<string, unknown>;

const onOlio = (arvo: unknown): arvo is Olio =>
  typeof arvo === 'object' && arvo !== null && !Array.isArray(arvo);

/** Clauden asetustiedosto luettuna. */
interface Asetustiedosto {
  /** Kirjoituskohde: symlinkistä sen osoittama tiedosto. */
  polku: string;
  /** Tavut sellaisina kuin ne luettiin; null, jos tiedostoa ei ole. */
  tavut: Buffer | null;
  oikeudet: number;
  teksti: string;
  juuri: Olio;
  palvelimet: Olio;
}

/** Miksi asetuksia ei voi muuttaa; mitään ei ole silloin kirjoitettu. */
export type Lukueste = 'eiClaudea' | 'lukukelvoton';

const onKansio = (polku: string): Promise<boolean> =>
  stat(polku).then(
    (s) => s.isDirectory(),
    () => false,
  );

/** Lukee ja tarkistaa asetukset. Puuttuva ja tyhjä tiedosto kelpaavat: niissä ei ole asetuksia. */
export async function lueClaudeAsetukset(polku: string): Promise<Asetustiedosto | Lukueste> {
  if (!(await onKansio(dirname(polku)))) return 'eiClaudea';
  const puuttuu = await lstat(polku).then(
    () => false,
    (e: NodeJS.ErrnoException) => e.code === 'ENOENT',
  );
  if (puuttuu) {
    return { polku, tavut: null, oikeudet: 0o600, teksti: '', juuri: {}, palvelimet: {} };
  }
  try {
    // Katkennut symlinkki, kansio, puuttuva lukuoikeus ja väärä merkistö päätyvät kaikki catchiin.
    const todellinen = await realpath(polku);
    const oikeudet = (await stat(todellinen)).mode & 0o777;
    const tavut = await readFile(todellinen);
    const teksti = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(tavut);
    const juuri: unknown = teksti.trim() === '' ? {} : JSON.parse(teksti);
    if (!onOlio(juuri)) return 'lukukelvoton';
    const palvelimet = juuri.mcpServers === undefined ? {} : juuri.mcpServers;
    if (!onOlio(palvelimet)) return 'lukukelvoton';
    return { polku: todellinen, tavut, oikeudet, teksti, juuri, palvelimet };
  } catch {
    return 'lukukelvoton';
  }
}

export const onPenni = (a: Asetustiedosto): boolean => Object.hasOwn(a.palvelimet, 'penni');

/** Uusi sisältö: vain mcpServers.penni muuttuu, avainten järjestys ja sisennys säilyvät. */
function lisattyna(a: Asetustiedosto, merkinta: McpMerkinta): string {
  const uusi = { ...a.juuri, mcpServers: { ...a.palvelimet, penni: merkinta } };
  const yhdellaRivilla = Object.keys(a.juuri).length > 0 && !a.teksti.trim().includes('\n');
  const sisennys = yhdellaRivilla ? undefined : (/^([ \t]+)"/m.exec(a.teksti)?.[1] ?? 2);
  const json = JSON.stringify(uusi, null, sisennys) + (/\n\s*$/.test(a.teksti) ? '\n' : '');
  return a.teksti.includes('\r\n') ? json.replaceAll('\n', '\r\n') : json;
}

/** Väliaikaistiedosto samaan kansioon ja levylle asti; kutsuja nimeää sen paikalleen. */
async function valiaikaiseen(
  kohde: string,
  sisalto: string | Buffer,
  oikeudet: number,
): Promise<string> {
  const valiaikainen = `${kohde}.${randomUUID()}.tmp`;
  try {
    const tiedosto = await open(valiaikainen, 'wx', 0o600);
    try {
      await tiedosto.writeFile(sisalto);
      await tiedosto.sync();
    } finally {
      await tiedosto.close();
    }
    await chmod(valiaikainen, oikeudet);
    return valiaikainen;
  } catch (e) {
    await rm(valiaikainen, { force: true });
    throw e;
  }
}

const samat = (a: Buffer | null, b: Buffer | null): boolean =>
  a === null || b === null ? a === b : a.equals(b);

const MUUTTUI = 'Clauden asetukset muuttuivat kesken lisäyksen. Yritä uudelleen.';

/**
 * Lisää tai korvaa Pennin yhteyden. Vanha tiedosto kopioidaan ensin Clauden kansioon.
 * `korvataan` = käyttäjälle on kerrottu, että vanha penni-kohta korvataan. Jos joku muu muuttaa
 * tiedostoa samalla, muutos luetaan mukaan kerran; toisella kerralla luovutetaan.
 */
export async function lisaaClaudeen(
  polku: string,
  merkinta: McpMerkinta,
  korvataan: boolean,
): Promise<'lisatty' | Lukueste> {
  for (let yritys = 0; yritys < 2; yritys++) {
    const a = await lueClaudeAsetukset(polku);
    if (typeof a === 'string') return a;
    if (onPenni(a) && !korvataan) throw new Error(MUUTTUI);
    const uusi = lisattyna(a, merkinta);
    if (a.tavut !== null) {
      if (uusi === a.teksti) return 'lisatty';
      // rename korvaisi myös kirjoitussuojatun tiedoston.
      await access(a.polku, constants.W_OK);
      // Tyhjä tiedosto ei saa korvata aiempaa kopiota.
      if (a.teksti.trim() !== '') {
        const kopio = join(dirname(polku), VARMUUSKOPIO);
        await rename(await valiaikaiseen(kopio, a.tavut, a.oikeudet), kopio);
      }
    }
    const valiaikainen = await valiaikaiseen(a.polku, uusi, a.oikeudet);
    try {
      const nyt = await lueClaudeAsetukset(polku);
      if (typeof nyt !== 'string' && nyt.polku === a.polku && samat(nyt.tavut, a.tavut)) {
        await rename(valiaikainen, a.polku);
        return 'lisatty';
      }
    } finally {
      await rm(valiaikainen, { force: true });
    }
  }
  throw new Error(MUUTTUI);
}
