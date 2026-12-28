import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VARMUUSKOPIO, lisaaClaudeen } from './claudeAsetukset.js';

// Toinen ohjelma muuttaa asetuksia lukemisen ja kirjoittamisen välissä: koukku ajetaan juuri
// ennen kuin varsinainen väliaikaistiedosto avataan.
const koukku = vi.hoisted(() => ({ ennenKirjoitusta: () => {} }));
vi.mock('node:fs/promises', async (alkuperainen) => {
  const fs = await alkuperainen<typeof import('node:fs/promises')>();
  return {
    ...fs,
    open: (...a: Parameters<typeof fs.open>) => {
      if (String(a[0]).includes('claude_desktop_config.json.')) koukku.ennenKirjoitusta();
      return fs.open(...a);
    },
  };
});

const MERKINTA = { command: '/Penni', args: ['mcp'] };
let kansio: string;
let asetukset: string;
beforeEach(() => {
  kansio = mkdtempSync(join(tmpdir(), 'penni-claude-'));
  asetukset = join(kansio, 'claude_desktop_config.json');
});
afterEach(() => rmSync(kansio, { recursive: true, force: true }));

describe('lisaaClaudeen: samanaikainen muutos', () => {
  it.each([
    ['muuttunut', '{"a":1}'],
    ['syntynyt', null],
  ])('%s tiedosto luetaan uudelleen, eikä muutos katoa', async (_, alku) => {
    if (alku !== null) writeFileSync(asetukset, alku);
    let kerrat = 0;
    koukku.ennenKirjoitusta = () => {
      if (kerrat++ === 0) writeFileSync(asetukset, '{"a":2,"uusi":true}');
    };
    expect(await lisaaClaudeen(asetukset, MERKINTA, false)).toBe('lisatty');
    expect(JSON.parse(readFileSync(asetukset, 'utf8'))).toEqual({
      a: 2,
      uusi: true,
      mcpServers: { penni: MERKINTA },
    });
    expect(readFileSync(join(kansio, VARMUUSKOPIO), 'utf8')).toBe('{"a":2,"uusi":true}');
  });

  it('jatkuvasti muuttuva tiedosto: luovutetaan, ja viimeisin sisältö jää', async () => {
    let kerrat = 0;
    koukku.ennenKirjoitusta = () => writeFileSync(asetukset, `{"a":${++kerrat}}`);
    await expect(lisaaClaudeen(asetukset, MERKINTA, false)).rejects.toThrow('muuttuivat');
    expect(kerrat).toBe(2);
    expect(readFileSync(asetukset, 'utf8')).toBe('{"a":2}');
    expect(readdirSync(kansio).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
