import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { luoTestiPdf } from '@penni/luku/testi';
import { luoEml } from '@penni/sahkoposti/testi';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { type McpAsetukset, luoMcpPalvelin, sallittuPolku } from './mcp.js';
import { luoTestikirja, siemennaTositteet } from './testi/kirja.js';

const TILIOTE = [
  'Tiliote',
  'TESTI OY',
  'Kausi: 01.02.2026 - 28.02.2026',
  'Kirjauspäivä Arvopäivä Saaja/Maksaja Määrä Saldo',
  '31.01.2026 Saldo 0,00',
  '02.02 02.02 ASIAKAS OY 100,00 100,00',
  '16.02 16.02 PILVIPALVELU -20,00 80,00',
  'Korttiosto',
  '28.02.2026 Saldo 80,00',
];
const KUITTI = ['Pilvipalvelu Oy', 'Kuitti', 'Päivämäärä 15.02.2026', 'Yhteensä 20,00 EUR'];

async function yhdista(asetukset: McpAsetukset): Promise<Client> {
  const [asiakasPaa, palvelinPaa] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'testi', version: '1' });
  await Promise.all([luoMcpPalvelin(asetukset).connect(palvelinPaa), client.connect(asiakasPaa)]);
  return client;
}

async function kutsu(client: Client, name: string, args: Record<string, unknown> = {}) {
  const vastaus = await client.callTool({ name, arguments: args });
  const [osa] = vastaus.content as { type: string; text: string }[];
  return { virhe: vastaus.isError === true, tulos: JSON.parse(osa?.text ?? 'null') };
}

describe('penni mcp', () => {
  let kirja: string;
  let kansio: string;

  beforeEach(async () => {
    kirja = luoTestikirja();
    await siemennaTositteet(kirja);
    kansio = mkdtempSync(join(tmpdir(), 'penni-mcp-'));
    mkdirSync(join(kansio, 'kuitit'));
    writeFileSync(join(kansio, 'helmikuu.pdf'), luoTestiPdf(TILIOTE));
    writeFileSync(join(kansio, 'kuitit', 'pilvi.pdf'), luoTestiPdf(KUITTI));
    // a statement in the receipt folder is not a receipt
    writeFileSync(join(kansio, 'kuitit', 'helmikuu.pdf'), luoTestiPdf(TILIOTE));
  });

  it('lists the tools with object schemas and offers no way to book, unlock or finalize', async () => {
    const client = await yhdista({ kirja, kansiot: [kansio] });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'alv_tilanne',
        'liite_lisays',
        'liitteet',
        'luonnos_muokkaus',
        'luonnos_poisto',
        'perustiedot',
        'puuttuvat_kuitit',
        'raportti',
        'saldot',
        'tilikaudet',
        'tiliote',
        'tilit_haku',
        'tosite',
        'tosite_luonnos',
        'tositteet_haku',
        'viennit_haku',
      ].sort(),
    );
    for (const t of tools) expect(t.inputSchema.type).toBe('object');
    const liite = tools.find((t) => t.name === 'liite_lisays');
    expect(Object.keys(liite?.inputSchema.properties ?? {})).toEqual(['tosite', 'polku', 'nimi']);
    expect(client.getInstructions()).toContain('luonnoksia');
  });

  it('answers a read tool and reports tool errors as {virhe, koodi}', async () => {
    const client = await yhdista({ kirja, kansiot: [] });
    expect((await kutsu(client, 'perustiedot')).tulos.nimi).toBe('Testi Oy');
    const booked = await kutsu(client, 'luonnos_poisto', { id: 1 });
    expect(booked).toMatchObject({ virhe: true, tulos: { koodi: 'LUONNOSVAIN' } });
    expect((await kutsu(client, 'eiole')).tulos.koodi).toBe('TYOKALU');
    expect((await kutsu(client, 'tosite', { id: 'x' })).tulos.koodi).toBe('SYOTE');
  });

  it('attaches the file inside an .eml, only from an allowed folder', async () => {
    const eml = luoEml({
      liitteet: [{ nimi: 'pilvi.pdf', tyyppi: 'application/pdf', data: luoTestiPdf(KUITTI) }],
    });
    writeFileSync(join(kansio, 'viesti.eml'), eml);
    const ulkona = mkdtempSync(join(tmpdir(), 'penni-mcp-ulkona-'));
    writeFileSync(join(ulkona, 'viesti.eml'), eml);
    const client = await yhdista({ kirja, kansiot: [kansio] });
    const { tulos } = await kutsu(client, 'tositteet_haku', { bucket: 'luonnos' });
    const tosite = tulos.tositteet[0].id;
    expect(await kutsu(client, 'liite_lisays', { tosite, polku: 'viesti.eml' })).toMatchObject({
      virhe: false,
      tulos: { nimi: 'pilvi.pdf', tyyppi: 'application/pdf' },
    });
    expect(
      await kutsu(client, 'liite_lisays', { tosite, polku: join(ulkona, 'viesti.eml') }),
    ).toMatchObject({ virhe: true, tulos: { koodi: 'KANSIO' } });
  });

  it('drafts a statement with its receipts and tags the client in the audit log', async () => {
    const client = await yhdista({ kirja, kansiot: [kansio] });
    const { virhe, tulos } = await kutsu(client, 'tiliote', {
      polku: 'helmikuu.pdf',
      kuittikansio: 'kuitit',
      luonnokset: true,
      tallennaTiliote: true,
    });
    expect(virhe).toBe(false);
    expect(tulos.rivit[1]).toMatchObject({
      kuitti: { nimi: 'pilvi.pdf', tasmays: 'summa' },
      kuittiLiitetty: true,
    });
    expect(tulos.kuititIlmanTapahtumaa).toEqual([]);
    expect(tulos.tilioteTosite.uusi).toBe(true);
    const storage = createSqliteStorage({}, { tiedosto: kirja });
    try {
      const loki = await storage.getLoki(tulos.rivit[1].luonnos);
      expect(loki.map((l) => l.lahde)).toEqual(['mcp:testi', 'mcp:testi']);
    } finally {
      storage.close();
    }
  });

  it('reads files only inside the allowed folders, also through symlinks', async () => {
    const ulkona = mkdtempSync(join(tmpdir(), 'penni-ulkona-'));
    writeFileSync(join(ulkona, 'salainen.pdf'), luoTestiPdf(['Salainen']));
    symlinkSync(join(ulkona, 'salainen.pdf'), join(kansio, 'linkki.pdf'));
    const client = await yhdista({ kirja, kansiot: [kansio] });
    for (const polku of [join(ulkona, 'salainen.pdf'), 'linkki.pdf', '../x/../../etc/hosts']) {
      const { virhe, tulos } = await kutsu(client, 'liite_lisays', { tosite: 2, polku });
      expect(virhe).toBe(true);
      expect(['KANSIO', 'TIEDOSTO']).toContain(tulos.koodi);
    }
    expect((await kutsu(client, 'liitteet', { tosite: 2 })).tulos.liitteet).toEqual([]);
    await expect(sallittuPolku(kansio, [])).rejects.toMatchObject({ koodi: 'KANSIO' });
    // a sibling folder that shares the prefix is outside
    mkdirSync(`${kansio}-toinen`);
    await expect(sallittuPolku(`${kansio}-toinen`, [kansio])).rejects.toMatchObject({
      koodi: 'KANSIO',
    });
  });

  it('refuses a receipt folder with a link that leads outside the allowed folders', async () => {
    const ulkona = mkdtempSync(join(tmpdir(), 'penni-ulkona-'));
    writeFileSync(join(ulkona, 'salainen.pdf'), luoTestiPdf(['Salainen Oy', 'Yhteensä 20,00 EUR']));
    symlinkSync(join(ulkona, 'salainen.pdf'), join(kansio, 'kuitit', 'linkki.pdf'));
    const client = await yhdista({ kirja, kansiot: [kansio] });
    const { virhe, tulos } = await kutsu(client, 'tiliote', {
      polku: 'helmikuu.pdf',
      kuittikansio: 'kuitit',
      luonnokset: true,
    });
    expect(virhe).toBe(true);
    expect(tulos.koodi).toBe('KANSIO');
    expect(tulos.virhe).toContain('linkki.pdf');
    // nothing was drafted: only the fixture draft exists
    const luonnokset = await kutsu(client, 'tositteet_haku', { bucket: 'luonnos' });
    expect(luonnokset.tulos.lukumaara).toBe(1);
  });

  it('--vain-luku leaves out every writing tool', async () => {
    const client = await yhdista({ kirja, kansiot: [kansio], vainLuku: true });
    const { tools } = await client.listTools();
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    expect((await kutsu(client, 'luonnos_poisto', { id: 2 })).tulos.koodi).toBe('TYOKALU');
  });

  it('--vain-luku reads every kind of data without changing the book file', async () => {
    const ennen = readFileSync(kirja);
    const client = await yhdista({ kirja, kansiot: [kansio], vainLuku: true });
    const { tools } = await client.listTools();
    const syotteet: Record<string, Record<string, unknown>> = {
      tosite: { id: 1 },
      liitteet: { tosite: 1 },
      raportti: { muoto: 'tulos/yleinen', pvm: '2026-12-31' },
      tilit_haku: { haku: 'pankki' },
    };
    for (const { name } of tools) {
      const { virhe, tulos } = await kutsu(client, name, syotteet[name] ?? {});
      expect(virhe, `${name}: ${JSON.stringify(tulos)}`).toBe(false);
    }
    expect((await kutsu(client, 'tositteet_haku', {})).tulos.lukumaara).toBeGreaterThan(0);
    expect(readFileSync(kirja).equals(ennen)).toBe(true);
  });

  it('--vain-luku explains an old book instead of migrating it', async () => {
    // better-sqlite3 on storage-sqliten riippuvuus, ei tämän paketin.
    const Database = createRequire(new URL('../../storage-sqlite/package.json', import.meta.url))(
      'better-sqlite3',
    );
    const db = new Database(kirja);
    db.exec('DELETE FROM migraatio WHERE versio > 0');
    db.close();
    const ennen = readFileSync(kirja);
    const client = await yhdista({ kirja, kansiot: [], vainLuku: true });
    const { virhe, tulos } = await kutsu(client, 'perustiedot');
    expect(virhe).toBe(true);
    expect(tulos.koodi).toBe('KIRJA');
    expect(tulos.virhe).toMatch(/^Kirja on tallennettu vanhemmalla Pennin versiolla/);
    expect(readFileSync(kirja).equals(ennen)).toBe(true);
  });

  it('serves over stdio as a real process and exits when the client leaves', async () => {
    const client = new Client({ name: 'stdio-testi', version: '1' });
    const kuljetus = new StdioClientTransport({
      command: process.execPath,
      args: [
        fileURLToPath(new URL('../dist/index.js', import.meta.url)),
        ...['mcp', '--kirja', kirja, '--kansio', kansio],
      ],
    });
    await client.connect(kuljetus);
    expect((await kutsu(client, 'perustiedot')).tulos.nimi).toBe('Testi Oy');
    const pid = kuljetus.pid as number;
    await client.close();
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
