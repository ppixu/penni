import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessageBoxOptions } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VARMUUSKOPIO } from './claudeAsetukset.js';
import { type TekoalyRiippuvuudet, tekoalyKasittelijat } from './tekoalySilta.js';

const OSOITE = 'http://127.0.0.1:4321';
const oma = { senderFrame: { url: `${OSOITE}/tekoaly` } };
const vieras = { senderFrame: { url: 'https://example.com/' } };
const PENNI = '/Applications/Penni.app/Contents/MacOS/Penni';

// Kaikki testit kirjoittavat vain tähän väliaikaiskansioon.
let juuri: string;
let claude: string;
let asetukset: string;
beforeEach(() => {
  juuri = mkdtempSync(join(tmpdir(), 'penni-claude-'));
  claude = join(juuri, 'Claude');
  asetukset = join(claude, 'claude_desktop_config.json');
  mkdirSync(claude);
});
afterEach(() => rmSync(juuri, { recursive: true, force: true }));

function kasittelijat(muutos: Partial<TekoalyRiippuvuudet> = {}) {
  const showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: ['/Users/a/Kuitit'] }));
  const vahvistus = vi.fn(async (_: MessageBoxOptions) => ({ response: 0 }));
  const k = tekoalyKasittelijat({
    annaOsoite: () => OSOITE,
    avoinKirja: () => '/Users/a/oletus.penni',
    komento: [PENNI],
    mas: false,
    claudeAsetukset: asetukset,
    valitsin: { showOpenDialog },
    vahvistus,
    ...muutos,
  });
  return { k, showOpenDialog, vahvistus };
}

describe('tekoalyKasittelijat', () => {
  it('antaa binäärin ja avoimen kirjan polun', () => {
    expect(kasittelijat().k.tiedot(oma)).toEqual({
      komento: [PENNI],
      kirja: '/Users/a/oletus.penni',
      este: null,
    });
  });

  it('kertoo, miksi yhteyttä ei voi antaa', () => {
    const este = (muutos: Partial<TekoalyRiippuvuudet>) => kasittelijat(muutos).k.tiedot(oma).este;
    const binaari = 'Penni.app/Contents/MacOS/Penni';
    expect(este({ mas: true })).toBe('appstore');
    expect(este({ komento: [`/Volumes/Penni/${binaari}`] })).toBe('sijainti');
    expect(este({ komento: [`/private/var/folders/x/AppTranslocation/Y/d/${binaari}`] })).toBe(
      'sijainti',
    );
  });

  it('kansion valinta palauttaa polun tai null, kun valinta perutaan', async () => {
    expect(await kasittelijat().k.valitseKansio(oma)).toBe('/Users/a/Kuitit');
    const peruttu = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) };
    expect(await kasittelijat({ valitsin: peruttu }).k.valitseKansio(oma)).toBeNull();
  });

  it('hylkää kutsut vieraalta sivulta', async () => {
    const { k, showOpenDialog } = kasittelijat();
    expect(() => k.tiedot(vieras)).toThrow();
    await expect(k.valitseKansio(vieras)).rejects.toThrow();
    expect(showOpenDialog).not.toHaveBeenCalled();
  });
});

const VALINNAT = { kansio: null, vainLuku: false, palkat: false };
const MERKINTA = { command: PENNI, args: ['mcp', '--kirja', '/Users/a/oletus.penni'] };
const lue = (polku = asetukset) => readFileSync(polku, 'utf8');
const kopio = () => join(claude, VARMUUSKOPIO);

describe('yhdistaClaude: syöte ja vahvistus', () => {
  it('hylkää vieraan sivun ja virheellisen syötteen kysymättä mitään', async () => {
    const { k, vahvistus } = kasittelijat();
    await expect(k.yhdistaClaude(vieras, VALINNAT)).rejects.toThrow('IPC-kutsu hylättiin');
    for (const syote of [
      undefined,
      null,
      'x',
      [],
      {},
      { kansio: null, vainLuku: false },
      { ...VALINNAT, vainLuku: 1 },
      { ...VALINNAT, palkat: 'true' },
      { ...VALINNAT, kansio: ['/Users/a/Kuitit'] },
      { ...VALINNAT, kansio: undefined },
      { ...VALINNAT, komento: ['/bin/sh'] },
    ]) {
      await expect(k.yhdistaClaude(oma, syote)).rejects.toThrow('valinnat eivät kelpaa');
    }
    expect(vahvistus).not.toHaveBeenCalled();
    expect(readdirSync(claude)).toEqual([]);
  });

  it('kelpuuttaa vain tässä ajossa valitun kansion', async () => {
    const { k, vahvistus } = kasittelijat();
    const kansiolla = { ...VALINNAT, kansio: '/Users/a/Kuitit' };
    await expect(k.yhdistaClaude(oma, kansiolla)).rejects.toThrow('Valitse kuittikansio');
    await k.valitseKansio(oma);
    await expect(k.yhdistaClaude(oma, { ...VALINNAT, kansio: '/Users/a' })).rejects.toThrow();
    expect(vahvistus).not.toHaveBeenCalled();

    expect(await k.yhdistaClaude(oma, kansiolla)).toBe('lisatty');
    expect(JSON.parse(lue()).mcpServers.penni.args).toEqual([
      ...MERKINTA.args,
      '--kansio',
      '/Users/a/Kuitit',
    ]);
    expect(vahvistus.mock.calls[0]?.[0].detail).toContain('kansiosta /Users/a/Kuitit');
  });

  it('kieltäytyy, kun yhteyttä ei voi antaa tai kirjaa ei ole auki', async () => {
    for (const muutos of [
      { mas: true },
      { komento: ['/Volumes/Penni/Penni.app/Contents/MacOS/Penni'] },
      { avoinKirja: () => null },
    ]) {
      const { k, vahvistus } = kasittelijat(muutos);
      await expect(k.yhdistaClaude(oma, VALINNAT)).rejects.toThrow();
      expect(vahvistus).not.toHaveBeenCalled();
    }
    expect(readdirSync(claude)).toEqual([]);
  });

  it('vahvistus kertoo kirjan, rajat ja Anthropicin; korvaamisen vain, kun vanha on', async () => {
    const { k, vahvistus } = kasittelijat();
    await k.yhdistaClaude(oma, VALINNAT);
    const eka = vahvistus.mock.calls[0]?.[0];
    expect(eka?.buttons).toEqual(['Lisää', 'Peruuta']);
    expect(eka?.cancelId).toBe(1);
    expect(eka?.detail).toContain('/Users/a/oletus.penni');
    expect(eka?.detail).toContain('kuitteja ei voi liittää');
    expect(eka?.detail).toContain('palkat ja yksityishenkilöiden nimet piilotetaan');
    expect(eka?.detail).toContain('Anthropicille');
    expect(eka?.detail).not.toContain('korvataan');

    await k.yhdistaClaude(oma, { kansio: null, vainLuku: true, palkat: true });
    const toka = vahvistus.mock.calls[1]?.[0].detail;
    expect(toka).toContain('Vain luku');
    expect(toka).toContain('Claude näkee yksittäiset palkat');
    expect(toka).toContain('Se korvataan tällä');
    expect(JSON.parse(lue()).mcpServers.penni.args).toEqual([
      ...MERKINTA.args,
      '--vain-luku',
      '--palkat',
    ]);
  });

  it('peruutus ei kirjoita mitään', async () => {
    writeFileSync(asetukset, '{"a":1}');
    const { k } = kasittelijat({ vahvistus: async () => ({ response: 1 }) });
    expect(await k.yhdistaClaude(oma, VALINNAT)).toBe('peruttu');
    expect(lue()).toBe('{"a":1}');
    expect(readdirSync(claude)).toEqual(['claude_desktop_config.json']);
  });
});

describe('yhdistaClaude: asetustiedosto', () => {
  const yhdista = (muutos: Partial<TekoalyRiippuvuudet> = {}) =>
    kasittelijat(muutos).k.yhdistaClaude(oma, VALINNAT);

  it('ilman Clauden kansiota ei luo mitään eikä kysy', async () => {
    rmSync(claude, { recursive: true });
    const { k, vahvistus } = kasittelijat();
    expect(await k.yhdistaClaude(oma, VALINNAT)).toBe('eiClaudea');
    expect(vahvistus).not.toHaveBeenCalled();
    expect(readdirSync(juuri)).toEqual([]);
  });

  it('luo puuttuvan tiedoston ja täyttää tyhjän', async () => {
    const odotettu = { mcpServers: { penni: MERKINTA } };
    expect(await yhdista()).toBe('lisatty');
    expect(JSON.parse(lue())).toEqual(odotettu);
    // Tyhjästä ei tehdä kopiota: se korvaisi aiemman hyvän kopion.
    writeFileSync(asetukset, ' \n');
    expect(await yhdista()).toBe('lisatty');
    expect(JSON.parse(lue())).toEqual(odotettu);
    expect(readdirSync(claude)).toEqual(['claude_desktop_config.json']);
  });

  it.each([
    ['rikkinäinen JSON', '{"mcpServers": {'],
    ['kommentti', '{} // oma'],
    ['taulukko', '[]'],
    ['null', 'null'],
    ['mcpServers taulukkona', '{"mcpServers": []}'],
    ['mcpServers null', '{"mcpServers": null}'],
    ['väärä merkistö', Buffer.from([0x7b, 0x22, 0xe4, 0x22, 0x3a, 0x31, 0x7d])],
  ])('lukukelvoton (%s): tiedosto jää ennalleen', async (_, sisalto) => {
    writeFileSync(asetukset, sisalto);
    const { k, vahvistus } = kasittelijat();
    expect(await k.yhdistaClaude(oma, VALINNAT)).toBe('lukukelvoton');
    expect(vahvistus).not.toHaveBeenCalled();
    expect(readFileSync(asetukset)).toEqual(Buffer.from(sisalto));
    expect(readdirSync(claude)).toEqual(['claude_desktop_config.json']);
  });

  it('muuttaa vain penni-kohdan: järjestys, sisennys, rivinvaihto ja oikeudet säilyvät', async () => {
    const vanha = {
      zeta: { teema: 'tumma', lista: [1, 2] },
      mcpServers: {
        muu: { command: 'npx', args: ['-y', 'x'], env: { AVAIN: 'ä"\\' } },
        penni: { command: '/vanha', args: [], env: { X: '1' } },
        toinen: { command: 'b' },
      },
      alfa: null,
    };
    const teksti = `${JSON.stringify(vanha, null, '\t')}\n`;
    writeFileSync(asetukset, teksti);
    chmodSync(asetukset, 0o640);
    expect(await yhdista()).toBe('lisatty');
    const uusi = { ...vanha, mcpServers: { ...vanha.mcpServers, penni: MERKINTA } };
    expect(lue()).toBe(`${JSON.stringify(uusi, null, '\t')}\n`);
    expect(statSync(asetukset).mode & 0o777).toBe(0o640);
    expect(lue(kopio())).toBe(teksti);
    expect(statSync(kopio()).mode & 0o777).toBe(0o640);
    expect(readdirSync(claude).sort()).toEqual(['claude_desktop_config.json', VARMUUSKOPIO]);

    // Sama yhteys uudelleen ei kirjoita, joten alkuperäinen kopio säilyy.
    expect(await yhdista()).toBe('lisatty');
    expect(lue(kopio())).toBe(teksti);
  });

  it('säilyttää yhden rivin muodon ja CRLF-rivinvaihdot', async () => {
    writeFileSync(asetukset, '{"a":1}');
    await yhdista();
    expect(lue()).toBe(JSON.stringify({ a: 1, mcpServers: { penni: MERKINTA } }));
    writeFileSync(asetukset, '{\r\n    "a": 1\r\n}\r\n');
    await yhdista();
    const odotettu = `${JSON.stringify({ a: 1, mcpServers: { penni: MERKINTA } }, null, 4)}\n`;
    expect(lue()).toBe(odotettu.replaceAll('\n', '\r\n'));
  });

  it('symlinkki säilyy, kohde muuttuu ja kopio jää Clauden kansioon', async () => {
    const muualla = join(juuri, 'dotfiles');
    mkdirSync(muualla);
    const kohde = join(muualla, 'claude.json');
    writeFileSync(kohde, '{"a":1}');
    symlinkSync(kohde, asetukset);
    expect(await yhdista()).toBe('lisatty');
    expect(JSON.parse(lue(kohde))).toEqual({ a: 1, mcpServers: { penni: MERKINTA } });
    expect(readdirSync(muualla)).toEqual(['claude.json']);
    expect(lue(kopio())).toBe('{"a":1}');
    expect(lue()).toBe(lue(kohde));

    rmSync(kohde);
    expect(await yhdista()).toBe('lukukelvoton');
    expect(readdirSync(muualla)).toEqual([]);
  });

  it('kirjoitussuojattua tiedostoa ei korvata, eikä väliaikaisia jää', async () => {
    writeFileSync(asetukset, '{"a":1}');
    chmodSync(asetukset, 0o444);
    await expect(yhdista()).rejects.toThrow('Clauden asetuksia ei voitu tallentaa (EACCES)');
    expect(lue()).toBe('{"a":1}');
    expect(readdirSync(claude)).toEqual(['claude_desktop_config.json']);
  });

  it('vahvistuksen aikana tehty muutos säilyy; uutta penni-kohtaa ei korvata kysymättä', async () => {
    writeFileSync(asetukset, '{"a":1}');
    const muuttuu = (sisalto: string) => ({
      vahvistus: async () => {
        writeFileSync(asetukset, sisalto);
        return { response: 0 };
      },
    });
    expect(await yhdista(muuttuu('{"a":2,"b":3}'))).toBe('lisatty');
    expect(JSON.parse(lue())).toEqual({ a: 2, b: 3, mcpServers: { penni: MERKINTA } });

    writeFileSync(asetukset, '{"a":1}');
    const muiden = '{"mcpServers":{"penni":{"command":"/muu"}}}';
    await expect(yhdista(muuttuu(muiden))).rejects.toThrow('muuttuivat');
    expect(lue()).toBe(muiden);
  });
});
