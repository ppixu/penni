import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KansiolupaPeruttu } from './kansioluvat.js';
import { KirjaIstunto } from './kirjaIstunto.js';
import { luoUusiKirja } from './uusiKirja.js';

// Kopioinnin epäonnistuminen kesken (levy täynnä): kohteeseen on ehtinyt syntyä osa tiedostosta.
const vika = vi.hoisted(() => ({ kopiointi: false }));
vi.mock('node:fs/promises', async (alkuperainen) => {
  const fs = await alkuperainen<typeof import('node:fs/promises')>();
  return {
    ...fs,
    copyFile: async (lahde: string, kohde: string, tila?: number) => {
      if (!vika.kopiointi) return fs.copyFile(lahde, kohde, tila);
      await fs.writeFile(kohde, 'puolikas', { flag: 'wx' });
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    },
  };
});

const SYOTE = {
  nimi: 'Testiyritys Oy',
  muoto: 'oy',
  alvVelvollinen: true,
  kausiAlkaa: '2026-01-01',
  kausiLoppuu: '2026-12-31',
};

let kansio: string;
let kohde: string;

beforeEach(() => {
  kansio = mkdtempSync(join(tmpdir(), 'penni-uusikirja-'));
  kohde = join(kansio, 'uusi.penni');
  vika.kopiointi = false;
});
afterEach(() => rmSync(kansio, { recursive: true, force: true }));

function riippuvuudet(valinta: string | null = kohde) {
  return {
    dialogi: {
      showSaveDialog: vi.fn(async (_asetukset: { defaultPath: string }) => ({
        canceled: valinta === null,
        filePath: valinta ?? '',
      })),
    },
    varmistaKansio: vi.fn(async (_polku: string) => undefined),
    avoinKirja: (): string | null => null,
    avaaKirja: vi.fn(async (_polku: string) => undefined),
  };
}

describe('luoUusiKirja', () => {
  it('luo siemennetyn kirjan valittuun tiedostoon ja avaa sen', async () => {
    const r = riippuvuudet();
    await luoUusiKirja(SYOTE, r);

    expect(r.dialogi.showSaveDialog.mock.calls[0]?.[0].defaultPath).toBe('Testiyritys Oy.penni');
    expect(r.avaaKirja.mock.calls).toEqual([[kohde]]);
    // Valmis kirja on yksi tiedosto: ei väliaikaistiedostoja eikä WAL-sisaruksia.
    expect(readdirSync(kansio)).toEqual(['uusi.penni']);

    const istunto = await KirjaIstunto.avaa(kohde);
    try {
      expect((await istunto.storage.getInit()).tilit.length).toBeGreaterThan(100);
      expect(await istunto.storage.getTilikaudet()).toMatchObject([
        { alkaa: '2026-01-01', loppuu: '2026-12-31' },
      ]);
      expect(await istunto.storage.getAsetukset()).toMatchObject({
        Nimi: 'Testiyritys Oy',
        muoto: 'oy',
        AlvVelvollinen: 'true',
      });
    } finally {
      await istunto.sulje();
    }
  });

  it('ehdottaa tiedostonimeä, jossa ei ole polkumerkkejä', async () => {
    const r = riippuvuudet(null);
    await luoUusiKirja({ ...SYOTE, nimi: '../A/B: C\\D' }, r);
    expect(r.dialogi.showSaveDialog.mock.calls[0]?.[0].defaultPath).toBe('A-B- C-D.penni');
  });

  it('peruutus ei kirjoita, kysy lupaa eikä avaa mitään', async () => {
    const r = riippuvuudet(null);
    await luoUusiKirja(SYOTE, r);
    expect(r.varmistaKansio).not.toHaveBeenCalled();
    expect(r.avaaKirja).not.toHaveBeenCalled();
    expect(readdirSync(kansio)).toEqual([]);
  });

  it('hylkää virheellisen syötteen ennen dialogia', async () => {
    const r = riippuvuudet();
    await expect(luoUusiKirja({ ...SYOTE, muoto: '' }, r)).rejects.toThrow(/yritysmuoto/i);
    await expect(luoUusiKirja(undefined, r)).rejects.toThrow();
    expect(r.dialogi.showSaveDialog).not.toHaveBeenCalled();
  });

  it.each(['', '-wal', '-shm'])('ei korvaa olemassa olevaa tiedostoa (%s)', async (paate) => {
    writeFileSync(kohde + paate, 'vanha sisältö');
    const r = riippuvuudet();
    await expect(luoUusiKirja(SYOTE, r)).rejects.toThrow(/ei korvaa olemassa olevaa/);
    expect(readdirSync(kansio)).toEqual([`uusi.penni${paate}`]);
    expect(readFileSync(kohde + paate, 'utf8')).toBe('vanha sisältö');
    expect(r.avaaKirja).not.toHaveBeenCalled();
  });

  it('kieltäytyy avoimesta kirjasta, myös symlinkin kautta', async () => {
    const linkki = join(kansio, 'linkki');
    symlinkSync(kansio, linkki);
    const r = { ...riippuvuudet(join(linkki, 'uusi.penni')), avoinKirja: () => kohde };
    await expect(luoUusiKirja(SYOTE, r)).rejects.toThrow(/parhaillaan auki/);
    expect(existsSync(kohde)).toBe(false);
  });

  it('kysyy kansioluvan ennen kirjoitusta; ilman lupaa mitään ei synny', async () => {
    const r = riippuvuudet();
    r.varmistaKansio.mockImplementation(async (polku) => {
      expect(polku).toBe(kohde);
      expect(readdirSync(kansio)).toEqual([]);
      throw new KansiolupaPeruttu('Penni ei saanut lupaa kansioon.');
    });
    await expect(luoUusiKirja(SYOTE, r)).rejects.toThrow(/ei saanut lupaa/);
    expect(readdirSync(kansio)).toEqual([]);
    expect(r.avaaKirja).not.toHaveBeenCalled();
  });

  it('poistaa keskeneräisen tiedoston, jos kirjoitus epäonnistuu', async () => {
    writeFileSync(join(kansio, 'muu.txt'), 'x');
    vika.kopiointi = true;
    const r = riippuvuudet();
    await expect(luoUusiKirja(SYOTE, r)).rejects.toThrow(/ENOSPC/);
    expect(readdirSync(kansio)).toEqual(['muu.txt']);
    expect(r.avaaKirja).not.toHaveBeenCalled();
  });

  it('jättää valmiin kirjan paikalleen ja kertoo siitä, jos avaaminen epäonnistuu', async () => {
    const r = riippuvuudet();
    r.avaaKirja.mockRejectedValue(new Error('portti varattu'));
    await expect(luoUusiKirja(SYOTE, r)).rejects.toThrow(/luotiin tiedostoon .*portti varattu/);
    expect(existsSync(kohde)).toBe(true);
  });

  // Vitest kääntää työtilapaketit lennossa, joten vain oikea Node paljastaa paketin, joka vie
  // pelkkää TypeScriptiä: käännetty pääprosessi kaatuisi siihen käynnistyessään.
  it('@penni/charts latautuu tavallisessa Nodessa', () => {
    const tuloste = execFileSync(
      process.execPath,
      [
        '--no-experimental-strip-types',
        '--input-type=module',
        '-e',
        "const c = await import('@penni/charts'); console.log(c.oletusTilit.length > 100);",
      ],
      { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' },
    );
    expect(tuloste.trim()).toBe('true');
  });
});
