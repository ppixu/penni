import { existsSync, linkSync, rmSync } from 'node:fs';
import type { Storage } from '@penni/engine';
import {
  SCHEMA_VERSIONS,
  type SqliteAjuri,
  type SqliteCoreSeed,
  createSqliteCoreStorage,
} from '@penni/storage-sqlite-core';
import Database from 'better-sqlite3';
import { luoBetterSqliteAjuri, luoLukevaBetterSqliteAjuri } from './ajuri-better.js';

/** Seed-data tuoreelle tietokannalle (sama muoto kuin conformance/memory-siemen). */
export type SqliteSeed = SqliteCoreSeed;

export interface SqliteOptions {
  /** Tiedostopolku; oletus ':memory:'. */
  tiedosto?: string;
  /**
   * Avaa olemassa oleva `tiedosto` vain luettavaksi: kirjoitukset hylätään, eikä kirjaa luoda,
   * siemennetä tai päivitetä. Heittää VanhaKirjaVirheen, jos kirja pitäisi ensin päivittää.
   */
  vainLuku?: boolean;
}

/** Vain luettavaksi avattava kirja on vanhempaa tallennusmuotoa, eikä sitä voi lukea päivittämättä. */
export class VanhaKirjaVirhe extends Error {
  override name = 'VanhaKirjaVirhe';
  constructor() {
    super(
      'Kirja on tallennettu vanhemmalla Pennin versiolla, eikä sitä voi päivittää, kun se avataan vain luettavaksi. Avaa kirja kerran Penni-sovelluksessa ja yritä sitten uudelleen.',
    );
  }
}

/** Onko kirjassa kaikki tämän version tarvitsemat migraatiot. Ei kirjoita mitään. */
function onAjanTasalla(ajuri: SqliteAjuri): boolean {
  if (!ajuri.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migraatio'"))
    return false;
  const tehdyt = new Set(ajuri.all('SELECT versio FROM migraatio').map((r) => Number(r.versio)));
  return SCHEMA_VERSIONS.every((_sql, versio) => tehdyt.has(versio));
}

function avaaLukeva(tiedosto: string | undefined): SqliteAjuri {
  if (tiedosto === undefined) throw new Error('vainLuku vaatii tiedoston');
  const ajuri = luoLukevaBetterSqliteAjuri(tiedosto);
  try {
    if (!onAjanTasalla(ajuri)) throw new VanhaKirjaVirhe();
  } catch (virhe) {
    ajuri.close();
    throw virhe;
  }
  return ajuri;
}

/** Storage-toteutus + close()-kahva yhteydelle. */
export interface SqliteStorage extends Storage {
  close(): void;
  /**
   * Kirjoita avoimesta kannasta yhtenäinen kopio tiedostoon `kohde`. Ei koskaan ylikirjoita
   * olemassa olevaa tiedostoa. Heittää, jos kopio ei läpäise eheystarkistusta.
   */
  varmuuskopioi(kohde: string): void;
}

/**
 * better-sqlite3-pohjainen Storage. Ohut kääre: avaa yhteyden + pragmat, delegoi koko logiikan
 * @penni/storage-sqlite-coreen. Ajaa migraatiot ja siementää tyhjän kannan ytimessä.
 */
export function createSqliteStorage(
  seed: SqliteSeed = {},
  options: SqliteOptions = {},
): SqliteStorage {
  const ajuri = options.vainLuku
    ? avaaLukeva(options.tiedosto)
    : luoBetterSqliteAjuri(options.tiedosto ?? ':memory:');
  const storage = createSqliteCoreStorage(ajuri, options.vainLuku ? {} : seed);
  return Object.assign(storage, {
    varmuuskopioi(kohde: string): void {
      if (existsSync(kohde)) throw new Error(`Varmuuskopiota ei tehty: ${kohde} on jo olemassa.`);
      // VACUUM INTO ottaa yhtenäisen tilannekuvan avoimesta kannasta (myös WAL-tilassa). Kopio
      // kirjoitetaan ensin väliaikaistiedostoon ja nimetään vasta tarkistettuna: synkronoitu
      // kansio (Dropbox) ei koskaan näe puolikasta varmuuskopiota oikealla nimellä.
      const osittainen = `${kohde}.osittainen`;
      rmSync(osittainen, { force: true });
      try {
        ajuri.run('VACUUM INTO ?', [osittainen]);
        const tarkistus = new Database(osittainen, { readonly: true });
        try {
          const tulos = tarkistus.pragma('integrity_check', { simple: true });
          if (tulos !== 'ok') throw new Error(`Varmuuskopion eheystarkistus epäonnistui: ${tulos}`);
        } finally {
          tarkistus.close();
        }
        // linkSync epäonnistuu (EEXIST), jos kohde ehti syntyä välissä — ei koskaan ylikirjoitusta.
        linkSync(osittainen, kohde);
        rmSync(osittainen);
      } catch (virhe) {
        rmSync(osittainen, { force: true });
        throw virhe;
      }
    },
  });
}
