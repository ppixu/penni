import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const aja = promisify(execFile);
const vaadi = createRequire(import.meta.url);

/**
 * Toinen kirjoittaja omassa prosessissaan (kuten työpöytäsovellus ja `penni mcp`). Prosessit
 * odottavat samaa alkuhetkeä, jotta kirjaukset todella limittyvät.
 */
const KIRJOITTAJA = `
const [, tiedosto, engine, sqlite, alku, maara] = process.argv;
const { tallennaMyyntilasku } = await import(engine);
const { createSqliteStorage } = await import(sqlite);
const s = createSqliteStorage({}, { tiedosto });
await new Promise((r) => setTimeout(r, Math.max(0, Number(alku) - Date.now())));
const rivit = [{ myyntiKpl: 1, aNetto: 10, alvKoodi: 0, alvProsentti: 0 }];
for (let i = 0; i < Number(maara); i++)
  await tallennaMyyntilasku(s, { pvm: '2026-06-01', rivit }, { aika: '2026-06-01T00:00:00.000Z' });
s.close();
`;

describe('kaksi prosessia samassa kirjassa', () => {
  let kansio: string;
  beforeEach(() => {
    kansio = mkdtempSync(join(tmpdir(), 'penni-kaksi-'));
  });
  afterEach(() => {
    rmSync(kansio, { recursive: true, force: true });
  });

  it('tosite- ja laskunumerot ovat yksikäsitteiset ja aukottomat', async () => {
    const tiedosto = join(kansio, 'kirja.penni');
    const siemen = {
      tilit: [
        { numero: 1700, tyyppi: 'AO', nimi: { fi: 'Myyntisaamiset' } },
        { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
      ],
      tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
      asetukset: { LaskuSaatavatili: '1700', OletusMyyntitili: '3000' },
    };
    createSqliteStorage(siemen, { tiedosto }).close();

    const MAARA = 60;
    const osoite = (paketti: string) => pathToFileURL(vaadi.resolve(paketti)).href;
    const argumentit = [
      '--input-type=module',
      '-e',
      KIRJOITTAJA,
      tiedosto,
      osoite('@penni/engine'),
      osoite('@penni/storage-sqlite'),
      String(Date.now() + 1500),
      String(MAARA),
    ];
    await Promise.all([
      aja(process.execPath, argumentit),
      aja(process.execPath, argumentit),
    ]);

    const s = createSqliteStorage({}, { tiedosto });
    const laskut = await s.listTositteet({});
    const laskuri = (await s.getAsetukset()).LaskuSeuraavaId;
    s.close();
    const odotettu = Array.from({ length: 2 * MAARA }, (_, i) => i + 1);
    const jarjestyksessa = (luvut: number[]) => luvut.sort((a, b) => a - b);
    expect(jarjestyksessa(laskut.map((t) => t.tunniste))).toEqual(odotettu);
    expect(jarjestyksessa(laskut.map((t) => Number(t.numero)))).toEqual(odotettu);
    expect(laskuri).toBe(String(2 * MAARA + 1));
  }, 120_000);
});
