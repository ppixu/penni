import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { TILIOTTEEN_MIME, type Tiliote } from '@penni/engine';
import { LukuVirhe, lueTiliotetiedosto, pdfTekstiLukija } from '@penni/luku';
import { TyokaluVirhe } from '@penni/tyokalut';

/**
 * Tiedostojen luku levyltä työkalujen syötteiksi. Rekisterin työkalut (@penni/tyokalut) eivät
 * koskaan saa polkua; polut avaa vain tämä kerros, jota komentorivi ja MCP-palvelin käyttävät.
 */

/** Liitteen MIME-tyyppi tiedostopäätteestä; työkalu tarkistaa vielä sisällön alkutavut. */
const LIITETYYPIT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

/** Lukee käyttäjän antaman tiedoston; lukuvirhe raportoidaan koodilla TIEDOSTO. */
export async function lueTiedosto(polku: string): Promise<Buffer> {
  try {
    return await readFile(polku);
  } catch (virhe) {
    throw new TyokaluVirhe(
      'TIEDOSTO',
      `Tiedostoa ei voi lukea: ${polku} (${(virhe as NodeJS.ErrnoException).code ?? String(virhe)})`,
    );
  }
}

/** `liite_lisays`-työkalun syöte tiedostosta. */
export async function liiteSyote(tosite: number, polku: string, nimi?: string): Promise<unknown> {
  const tyyppi = LIITETYYPIT[extname(polku).toLowerCase()];
  if (tyyppi === undefined)
    throw new TyokaluVirhe(
      'TIEDOSTOTYYPPI',
      `Tuntematon liitetyyppi: ${polku}. Sallitut: .pdf, .jpg, .jpeg, .png.`,
    );
  const tavut = await lueTiedosto(polku);
  return { tosite, nimi: nimi ?? basename(polku), tyyppi, data: tavut.toString('base64') };
}

async function lueTiliote(tavut: Uint8Array): Promise<Tiliote> {
  try {
    return await lueTiliotetiedosto(new Uint8Array(tavut));
  } catch (virhe) {
    if (virhe instanceof LukuVirhe && virhe.koodi === 'CSV_SARAKKEET')
      throw new TyokaluVirhe(
        virhe.koodi,
        'CSV-tiedoston pankkia ei tunnistettu. Komentorivi tarvitsee tunnetun pankin ' +
          'CSV-muodon; muun CSV:n sarakkeet voi valita Pennin Tuo tiliote -sivulla.',
      );
    if (virhe instanceof LukuVirhe) throw new TyokaluVirhe(virhe.koodi, virhe.message);
    throw virhe;
  }
}

/** Onko PDF pankin kuukausitiliote? Tiliotteet ovat usein samassa kansiossa kuittien kanssa. */
async function onkoTiliote(tavut: Uint8Array): Promise<boolean> {
  try {
    const t = await lueTiliotetiedosto(new Uint8Array(tavut));
    return t.muoto === 'kuukausitiliote' && t.kausi !== undefined && t.kausiPaatelty !== true;
  } catch {
    return false;
  }
}

/**
 * Lukee kuittikansion (ei alikansioita) `tiliote`-työkalun kuiteiksi. Tiliotteet ja muut kuin
 * PDF-, JPEG- ja PNG-tiedostot ohitetaan. Kuva tai skannaus, josta ei saada tekstiä, tulee mukaan
 * lukuvirheen kanssa, jotta se näkyy tuloksessa ja sen voi liittää `liite`-komennolla.
 *
 * `tarkistaPolku` palauttaa luettavan polun tai heittää virheen. MCP-palvelin antaa sen, koska
 * sallitussakin kansiossa voi olla symbolilinkki kansion ulkopuolelle.
 */
export async function lueKuittikansio(
  kansio: string,
  tarkistaPolku: (polku: string) => Promise<string> = async (polku) => polku,
): Promise<unknown[]> {
  let nimet: string[];
  try {
    nimet = (await readdir(kansio)).sort();
  } catch (virhe) {
    throw new TyokaluVirhe(
      'TIEDOSTO',
      `Kansiota ei voi lukea: ${kansio} (${(virhe as NodeJS.ErrnoException).code ?? String(virhe)})`,
    );
  }
  const lukija = pdfTekstiLukija();
  const kuitit: unknown[] = [];
  for (const nimi of nimet) {
    const tyyppi = LIITETYYPIT[extname(nimi).toLowerCase()];
    if (nimi.startsWith('.') || tyyppi === undefined) continue;
    const polku = await tarkistaPolku(join(kansio, nimi));
    if (!(await stat(polku)).isFile()) continue;
    const tavut = await lueTiedosto(polku);
    const perus = { nimi, tyyppi, data: tavut.toString('base64') };
    if (tyyppi !== 'application/pdf') {
      kuitit.push({ ...perus, lukuvirhe: 'Kuvatiedostosta ei lueta tekstiä.' });
      continue;
    }
    if (await onkoTiliote(tavut)) continue;
    try {
      const tulos = await lukija.lue(polku);
      kuitit.push(
        tulos.ok ? { ...perus, kuitti: tulos.kuitti } : { ...perus, lukuvirhe: tulos.virhe },
      );
    } catch (virhe) {
      kuitit.push({ ...perus, lukuvirhe: virhe instanceof Error ? virhe.message : String(virhe) });
    }
  }
  return kuitit;
}

export interface TiliotePyynto {
  polku: string;
  tili?: number;
  luonnokset?: boolean;
  rivit?: unknown;
  kuittikansio?: string;
  tallennaTiliote?: boolean;
  /** Kuittikansion jokaisen tiedoston tarkistus, ks. lueKuittikansio. */
  tarkistaPolku?: (polku: string) => Promise<string>;
}

/** `tiliote`-työkalun syöte: luettu tiliote, kuittikansion kuitit ja tallennettava tiedosto. */
export async function tilioteSyote(p: TiliotePyynto): Promise<unknown> {
  const tavut = await lueTiedosto(p.polku);
  const tiliote = await lueTiliote(tavut);
  const kuitit =
    p.kuittikansio !== undefined
      ? await lueKuittikansio(p.kuittikansio, p.tarkistaPolku)
      : undefined;
  return {
    tiliote,
    ...(p.tili !== undefined ? { tili: p.tili } : {}),
    ...(p.luonnokset === true ? { luonnokset: true } : {}),
    ...(p.rivit !== undefined ? { rivit: p.rivit } : {}),
    ...(kuitit !== undefined ? { kuitit } : {}),
    ...(p.tallennaTiliote === true
      ? {
          tallennaTiliote: {
            nimi: basename(resolve(p.polku)),
            tyyppi: TILIOTTEEN_MIME[tiliote.lahde ?? 'pdf'],
            data: tavut.toString('base64'),
          },
        }
      : {}),
  };
}
