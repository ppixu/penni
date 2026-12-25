import { constants } from 'node:fs';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type KirjanpitoSyote, luoKirjanpidonSiemen, varmistaKirjanpitoSyote } from '@penni/charts';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { varmistaVapaaKohde } from './vapaaKohde.js';

export interface UusiKirjaRiippuvuudet {
  /** Se osa Electronin dialog-moduulista, jota luonti tarvitsee. */
  dialogi: {
    showSaveDialog(asetukset: {
      title: string;
      defaultPath: string;
      filters: { name: string; extensions: string[] }[];
    }): Promise<{ canceled: boolean; filePath: string }>;
  };
  /** Kansioluvan varmistus ennen kirjoitusta (MAS); peruutus heittää. */
  varmistaKansio: (polku: string) => Promise<void>;
  /** Parhaillaan avoimen kirjan polku tai null. */
  avoinKirja: () => string | null;
  /** Vaihtaa sovelluksen näyttämään annettua kirjaa (paa.ts:n avaaKirja). */
  avaaKirja: (polku: string) => Promise<void>;
}

/** Tallennusdialogin ehdotus kirjan nimestä: ei polkumerkkejä, ohjausmerkkejä eikä alkupisteitä. */
function ehdotettuNimi(nimi: string): string {
  const siisti = nimi
    .replace(/[/\\:*?"<>|\p{Cc}]/gu, '-')
    .replace(/^[.\-\s]+/, '')
    .slice(0, 80)
    .trim();
  return `${siisti || 'kirjanpito'}.penni`;
}

/**
 * Kirjoittaa siemennetyn kirjan tiedostoon `kohde`. Kirja rakennetaan ja suljetaan ensin
 * väliaikaiskansiossa, joten kohteeseen ei synny SQLite-sisaruksia eikä puolikasta kirjaa.
 * COPYFILE_EXCL: tiedostoa ei korvata, vaikka se ilmestyisi tarkistuksen jälkeen.
 */
async function kirjoitaUusiKirja(syote: KirjanpitoSyote, kohde: string): Promise<void> {
  const kansio = await mkdtemp(join(tmpdir(), 'penni-uusi-'));
  try {
    const valmis = join(kansio, 'kirja.penni');
    createSqliteStorage(luoKirjanpidonSiemen(syote), { tiedosto: valmis }).close();
    try {
      await copyFile(valmis, kohde, constants.COPYFILE_EXCL);
    } catch (virhe) {
      // EEXIST: tiedosto on jonkun muun. Muuten kohteessa on enintään tämän kopioinnin puolikas.
      if ((virhe as NodeJS.ErrnoException).code !== 'EEXIST') await rm(kohde, { force: true });
      throw new Error(`Kirjan ${kohde} luonti epäonnistui: ${(virhe as Error).message}`);
    }
  } finally {
    await rm(kansio, { recursive: true, force: true });
  }
}

/**
 * Velhon "Luo kirjanpito" työpöydällä: tarkistaa sivulta tulleen syötteen, kysyy tallennuspaikan,
 * luo siemennetyn `.penni`-tiedoston ja avaa sen. Dialogin peruutus ei muuta mitään. Olemassa
 * olevaa tai avointa kirjaa ei koskaan korvata, vaikka käyttäjä vahvistaisi korvaamisen dialogissa.
 */
export async function luoUusiKirja(arvo: unknown, r: UusiKirjaRiippuvuudet): Promise<void> {
  const syote = varmistaKirjanpitoSyote(arvo);
  const valinta = await r.dialogi.showSaveDialog({
    title: 'Uusi kirjanpito',
    defaultPath: ehdotettuNimi(syote.nimi),
    filters: [{ name: 'Penni-kirjanpito', extensions: ['penni'] }],
  });
  const kohde = valinta.filePath;
  if (valinta.canceled || !kohde) return;
  // Lupa ensin: vasta sen kanssa kansion sisältö näkyy varmasti hiekkalaatikossa.
  await r.varmistaKansio(kohde);
  await varmistaVapaaKohde(kohde, r.avoinKirja(), 'Kirjanpidon luonti');
  await kirjoitaUusiKirja(syote, kohde);
  try {
    await r.avaaKirja(kohde);
  } catch (virhe) {
    const syy = virhe instanceof Error ? virhe.message : String(virhe);
    throw new Error(
      `Kirjanpito luotiin tiedostoon ${kohde}, mutta sen avaaminen epäonnistui: ${syy}`,
    );
  }
}
