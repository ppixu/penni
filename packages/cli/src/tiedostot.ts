import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { TILIOTTEEN_MIME, type Tiliote } from '@penni/engine';
import { LukuVirhe, lueTiliotetiedosto, lueViesti, pdfTekstiLukija } from '@penni/luku';
import {
  type Viesti,
  type Viestiliite,
  onkoViesti,
  viestinOngelma,
  yksilollinenNimi,
} from '@penni/sahkoposti';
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

/** Lukee ja purkaa .eml-viestin; lukuvirhe raportoidaan koodilla TIEDOSTO. */
async function avaaViesti(polku: string): Promise<Viesti> {
  try {
    return await lueViesti(polku);
  } catch (virhe) {
    const syy = (virhe as NodeJS.ErrnoException).code ?? (virhe as Error).message;
    throw new TyokaluVirhe('TIEDOSTO', `Tiedostoa ei voi lukea: ${polku} (${syy})`);
  }
}

/** Viestin ainoa liite. Useammasta ei valita käyttäjän puolesta, vaan virhe luettelee nimet. */
async function viestinAinoaLiite(polku: string): Promise<Viestiliite> {
  const viesti = await avaaViesti(polku);
  const [liite, ...muut] = viesti.liitteet;
  if (liite === undefined)
    throw new TyokaluVirhe('EI_LIITETTA', `${polku}: ${viestinOngelma(viesti)}`);
  if (muut.length > 0 || viesti.liianSuuret.length > 0)
    throw new TyokaluVirhe(
      'MONTA_LIITETTA',
      `Viestissä on monta liitettä: ${[...viesti.liitteet.map((l) => l.nimi), ...viesti.liianSuuret].join(', ')}. Tallenna oikea liite omaksi tiedostokseen ja anna se.`,
    );
  return liite;
}

/** PDF-kuitista luetut tiedot työkalun syötteeseen; tyhjä, jos tekstiä ei saada. */
async function luettuKuitti(nimi: string, tyyppi: string, tavut: Uint8Array): Promise<object> {
  if (tyyppi !== 'application/pdf') return {};
  try {
    const tulos = await pdfTekstiLukija().lue(nimi, new Uint8Array(tavut));
    return tulos.ok ? { kuitti: tulos.kuitti } : {};
  } catch {
    return {}; // liite tallennetaan silti
  }
}

/** `liite_lisays`-työkalun syöte tiedostosta tai sähköpostiviestin (.eml) ainoasta liitteestä. */
export async function liiteSyote(tosite: number, polku: string, nimi?: string): Promise<unknown> {
  if (onkoViesti(polku)) {
    const liite = await viestinAinoaLiite(polku);
    const data = Buffer.from(liite.data).toString('base64');
    const kuitti = await luettuKuitti(liite.nimi, liite.tyyppi, liite.data);
    return { tosite, nimi: nimi ?? liite.nimi, tyyppi: liite.tyyppi, data, ...kuitti };
  }
  const tyyppi = LIITETYYPIT[extname(polku).toLowerCase()];
  if (tyyppi === undefined)
    throw new TyokaluVirhe(
      'TIEDOSTOTYYPPI',
      `Tuntematon liitetyyppi: ${polku}. Sallitut: .pdf, .jpg, .jpeg, .png, .eml.`,
    );
  const tavut = await lueTiedosto(polku);
  return {
    tosite,
    nimi: nimi ?? basename(polku),
    tyyppi,
    data: tavut.toString('base64'),
    ...(await luettuKuitti(basename(polku), tyyppi, tavut)),
  };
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
 * PDF-, JPEG-, PNG- ja .eml-tiedostot ohitetaan. Sähköpostiviestin jokainen liite on oma
 * kuittinsa. Kuva tai skannaus, josta ei saada tekstiä, tulee mukaan
 * lukuvirheen kanssa, jotta se näkyy tuloksessa ja sen voi liittää `liite`-komennolla.
 *
 * `tarkistaPolku` palauttaa luettavan polun tai heittää virheen. MCP-palvelin antaa sen, koska
 * sallitussakin kansiossa voi olla symbolilinkki kansion ulkopuolelle.
 */
export async function lueKuittikansio(
  kansio: string,
  tarkistaPolku: (polku: string) => Promise<string> = async (polku) => polku,
): Promise<{ kuitit: unknown[]; lukematta: { nimi: string; syy: string }[] }> {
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
  const lukematta: { nimi: string; syy: string }[] = [];
  // Työkalu tunnistaa kuitin nimestä, joten eri viestien samannimiset liitteet erotetaan.
  const varatut = new Set(nimet.map((n) => n.toLowerCase()));

  const lisaa = async (nimi: string, tyyppi: string, tavut: Uint8Array): Promise<void> => {
    const perus = { nimi, tyyppi, data: Buffer.from(tavut).toString('base64') };
    if (tyyppi !== 'application/pdf') {
      kuitit.push({ ...perus, lukuvirhe: 'Kuvatiedostosta ei lueta tekstiä.' });
      return;
    }
    if (await onkoTiliote(tavut)) return;
    try {
      const tulos = await lukija.lue(nimi, tavut);
      kuitit.push(
        tulos.ok ? { ...perus, kuitti: tulos.kuitti } : { ...perus, lukuvirhe: tulos.virhe },
      );
    } catch (virhe) {
      kuitit.push({ ...perus, lukuvirhe: virhe instanceof Error ? virhe.message : String(virhe) });
    }
  };

  for (const nimi of nimet) {
    const viesti = onkoViesti(nimi);
    const tyyppi = LIITETYYPIT[extname(nimi).toLowerCase()];
    if (nimi.startsWith('.') || (tyyppi === undefined && !viesti)) continue;
    const polku = await tarkistaPolku(join(kansio, nimi));
    if (!(await stat(polku)).isFile()) continue;
    if (tyyppi !== undefined) {
      await lisaa(nimi, tyyppi, await lueTiedosto(polku));
      continue;
    }
    try {
      const purettu = await lueViesti(polku);
      for (const l of purettu.liitteet)
        await lisaa(yksilollinenNimi(l.nimi, varatut), l.tyyppi, l.data);
      const ongelma = viestinOngelma(purettu);
      if (ongelma !== null) lukematta.push({ nimi, syy: ongelma });
    } catch (virhe) {
      lukematta.push({ nimi, syy: virhe instanceof Error ? virhe.message : String(virhe) });
    }
  }
  return { kuitit, lukematta };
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
  const kansio =
    p.kuittikansio !== undefined
      ? await lueKuittikansio(p.kuittikansio, p.tarkistaPolku)
      : undefined;
  return {
    tiliote,
    ...(p.tili !== undefined ? { tili: p.tili } : {}),
    ...(p.luonnokset === true ? { luonnokset: true } : {}),
    ...(p.rivit !== undefined ? { rivit: p.rivit } : {}),
    ...(kansio ? { kuitit: kansio.kuitit } : {}),
    ...(kansio && kansio.lukematta.length > 0 ? { lukematta: kansio.lukematta } : {}),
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
