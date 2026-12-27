import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VanhaKirjaVirhe, createSqliteStorage } from './index.js';

let kansio: string;
let kirja: string;
beforeEach(() => {
  kansio = mkdtempSync(join(tmpdir(), 'penni-vainluku-'));
  kirja = join(kansio, 'kirja.penni');
  createSqliteStorage({ asetukset: { Nimi: 'Testi Oy' } }, { tiedosto: kirja }).close();
});
afterEach(() => rmSync(kansio, { recursive: true, force: true }));

describe('createSqliteStorage — vainLuku', () => {
  it('lukee kirjan mutta ei salli kirjoituksia eikä muuta tiedostoa', async () => {
    const ennen = readFileSync(kirja);
    const storage = createSqliteStorage({}, { tiedosto: kirja, vainLuku: true });
    try {
      expect((await storage.getAsetukset()).Nimi).toBe('Testi Oy');
      await expect(storage.patchAsetukset({ Nimi: 'Muutettu' })).rejects.toThrow(/readonly/);
    } finally {
      storage.close();
    }
    expect(readFileSync(kirja).equals(ennen)).toBe(true);
    expect(readdirSync(kansio)).toEqual(['kirja.penni']);
  });

  it('näkee toisen avoimen yhteyden kirjoitukset', async () => {
    const kirjoittaja = createSqliteStorage({}, { tiedosto: kirja });
    const lukija = createSqliteStorage({}, { tiedosto: kirja, vainLuku: true });
    try {
      await kirjoittaja.patchAsetukset({ Nimi: 'Uusi nimi' });
      expect((await lukija.getAsetukset()).Nimi).toBe('Uusi nimi');
    } finally {
      lukija.close();
      kirjoittaja.close();
    }
  });

  it.each([
    ['viimeinen päivitys puuttuu', 'DELETE FROM migraatio WHERE versio > 0'],
    ['päivitystaulu puuttuu', 'DROP TABLE migraatio'],
  ])('ei päivitä vanhaa kirjaa vaan kertoo siitä: %s', (_nimi, sql) => {
    const db = new Database(kirja);
    db.exec(sql);
    db.close();
    const ennen = readFileSync(kirja);
    expect(() => createSqliteStorage({}, { tiedosto: kirja, vainLuku: true })).toThrow(
      VanhaKirjaVirhe,
    );
    expect(readFileSync(kirja).equals(ennen)).toBe(true);
    // Yhteys suljettiin: sisaruksia ei jää.
    expect(readdirSync(kansio)).toEqual(['kirja.penni']);
  });

  it('ei luo puuttuvaa kirjaa', () => {
    const puuttuva = join(kansio, 'puuttuva.penni');
    expect(() => createSqliteStorage({}, { tiedosto: puuttuva, vainLuku: true })).toThrow();
    expect(existsSync(puuttuva)).toBe(false);
  });
});
