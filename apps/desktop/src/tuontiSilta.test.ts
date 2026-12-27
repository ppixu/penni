import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KitsasYhteenveto } from '@penni/tuonti';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TuonninTulos } from './tuoKirja.js';
import { type TuontiDialogi, tuontiKasittelijat } from './tuontiSilta.js';

const OSOITE = 'http://127.0.0.1:4321';

function tapahtuma(url: string | null = `${OSOITE}/tuonti`) {
  return { senderFrame: url === null ? null : { url }, sender: { send: vi.fn() } };
}

const juuri = mkdtempSync(join(tmpdir(), 'penni-tuontiSilta-'));
afterAll(() => rmSync(juuri, { recursive: true, force: true }));
const lahde = join(juuri, 'oy.kitsas');
const kohde = join(juuri, 'kirjanpito.penni');
const muuKirja = join(juuri, 'muu.penni');
const linkki = join(juuri, 'linkki.kitsas');
writeFileSync(lahde, 'kitsas');
writeFileSync(muuKirja, 'muu');
symlinkSync(muuKirja, linkki);
// Tuonti ei korvaa olemassa olevaa kirjaa, joten jokainen testi alkaa vapaasta kohteesta.
beforeEach(() => {
  for (const paate of ['', '-wal', '-shm']) rmSync(kohde + paate, { force: true });
});

function dialogi(): TuontiDialogi {
  return {
    showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: [lahde] }),
    showSaveDialog: vi.fn().mockResolvedValue({ canceled: false, filePath: kohde }),
  };
}

function riippuvuudet() {
  return {
    annaOsoite: () => OSOITE,
    avoinKirja: (): string | null => null,
    avaaKirja: vi.fn().mockResolvedValue(undefined),
    esikatsele: vi.fn(() => ({}) as KitsasYhteenveto),
    tuo: vi.fn(async (_lahde: string, k: string) => {
      writeFileSync(k, 'penni');
      return { kohde: k } as TuonninTulos;
    }),
  };
}

describe('tuontiKasittelijat', () => {
  it('koko polku: valitse → suorita → avaa', async () => {
    const r = riippuvuudet();
    const k = tuontiKasittelijat(dialogi(), r);
    expect(await k.valitse(tapahtuma())).toEqual({ polku: lahde, yhteenveto: {} });
    expect((await k.suorita(tapahtuma(), lahde))?.kohde).toBe(kohde);
    expect(r.tuo).toHaveBeenCalledWith(lahde, kohde, expect.any(Function), r.avoinKirja);
    await k.avaa(tapahtuma(), kohde);
    expect(r.avaaKirja).toHaveBeenCalledWith(kohde);
  });

  it('suorita hylkää lähteen, jota ei valittu dialogista, avaamatta tallennusdialogia', async () => {
    const r = riippuvuudet();
    const d = dialogi();
    const k = tuontiKasittelijat(d, r);
    await k.valitse(tapahtuma());
    await expect(k.suorita(tapahtuma(), muuKirja)).rejects.toThrow(/Pääsy estetty/);
    await expect(k.suorita(tapahtuma(), `${juuri}/x/../muu.penni`)).rejects.toThrow(
      /Pääsy estetty/,
    );
    await expect(k.suorita(tapahtuma(), linkki)).rejects.toThrow(/Pääsy estetty/);
    expect(d.showSaveDialog).not.toHaveBeenCalled();
    expect(r.tuo).not.toHaveBeenCalled();
  });

  it('avaa hylkää kirjan, jota ei tuotu tässä istunnossa', async () => {
    const r = riippuvuudet();
    const k = tuontiKasittelijat(dialogi(), r);
    await expect(k.avaa(tapahtuma(), muuKirja)).rejects.toThrow(/Pääsy estetty/);
    await expect(k.avaa(tapahtuma(), join(juuri, 'uusi.penni'))).rejects.toThrow(/Pääsy estetty/);
    expect(r.avaaKirja).not.toHaveBeenCalled();
  });

  it('hylkää vieraan lähettäjän kaikissa kanavissa', async () => {
    const r = riippuvuudet();
    const d = dialogi();
    const k = tuontiKasittelijat(d, r);
    await k.valitse(tapahtuma());
    await k.suorita(tapahtuma(), lahde);
    const vieras = tapahtuma('http://127.0.0.1:9999/');
    await expect(k.valitse(vieras)).rejects.toThrow(/IPC-kutsu hylättiin/);
    await expect(k.suorita(vieras, lahde)).rejects.toThrow(/IPC-kutsu hylättiin/);
    await expect(k.avaa(tapahtuma(null), kohde)).rejects.toThrow(/IPC-kutsu hylättiin/);
    expect(d.showOpenDialog).toHaveBeenCalledTimes(1);
    expect(r.avaaKirja).not.toHaveBeenCalled();
  });

  it('lukee lähteen lueLahde-kääreen kautta sekä esikatselussa että tuonnissa', async () => {
    const r = riippuvuudet();
    const kopio = join(juuri, 'kopio.kitsas');
    const luetut: string[] = [];
    const k = tuontiKasittelijat(dialogi(), {
      ...r,
      lueLahde: async (polku, lue) => {
        luetut.push(polku);
        return lue(kopio);
      },
    });
    await k.valitse(tapahtuma());
    expect(r.esikatsele).toHaveBeenCalledWith(kopio);
    await k.suorita(tapahtuma(), lahde);
    expect(r.tuo).toHaveBeenCalledWith(kopio, kohde, expect.any(Function), r.avoinKirja);
    expect(luetut).toEqual([lahde, lahde]);
  });

  it('varmistaa kohteen kansion ennen tuontia, ja epäonnistunut varmistus peruu tuonnin', async () => {
    const r = riippuvuudet();
    const varmistaKohde = vi.fn().mockResolvedValue(undefined);
    const k = tuontiKasittelijat(dialogi(), { ...r, varmistaKohde });
    await k.valitse(tapahtuma());
    await k.suorita(tapahtuma(), lahde);
    expect(varmistaKohde).toHaveBeenCalledWith(kohde);

    const r2 = riippuvuudet();
    const k2 = tuontiKasittelijat(dialogi(), {
      ...r2,
      varmistaKohde: vi.fn().mockRejectedValue(new Error('toiminto peruttiin')),
    });
    await k2.valitse(tapahtuma());
    await expect(k2.suorita(tapahtuma(), lahde)).rejects.toThrow(/peruttiin/);
    expect(r2.tuo).not.toHaveBeenCalled();
  });

  it.each(['', '-wal', '-shm'])(
    'ei tuo olemassa olevan kirjan päälle, vaikka korvaaminen vahvistettaisiin (%s)',
    async (paate) => {
      const r = riippuvuudet();
      const k = tuontiKasittelijat(dialogi(), r);
      await k.valitse(tapahtuma());
      writeFileSync(kohde + paate, 'vanha kirja');
      await expect(k.suorita(tapahtuma(), lahde)).rejects.toThrow(
        /Tuonti ei korvaa olemassa olevaa kirjaa/,
      );
      expect(r.tuo).not.toHaveBeenCalled();
      expect(readFileSync(kohde + paate, 'utf8')).toBe('vanha kirja');
    },
  );

  it('ei tuo avoimen kirjan päälle; kansiolupa kysytään ennen tarkistusta', async () => {
    const r = { ...riippuvuudet(), avoinKirja: () => kohde };
    const varmistaKohde = vi.fn().mockResolvedValue(undefined);
    const k = tuontiKasittelijat(dialogi(), { ...r, varmistaKohde });
    await k.valitse(tapahtuma());
    await expect(k.suorita(tapahtuma(), lahde)).rejects.toThrow(/parhaillaan auki/);
    expect(varmistaKohde).toHaveBeenCalledWith(kohde);
    expect(r.tuo).not.toHaveBeenCalled();
  });

  it('ehdottaa lähteen kansiosta nimeä, joka on vapaa', async () => {
    const d = dialogi();
    const k = tuontiKasittelijat(d, riippuvuudet());
    await k.valitse(tapahtuma());
    await k.suorita(tapahtuma(), lahde);
    writeFileSync(join(juuri, 'kirjanpito-2.penni-wal'), 'jäänne');
    await k.suorita(tapahtuma(), lahde).catch(() => undefined);
    const ehdotukset = vi.mocked(d.showSaveDialog).mock.calls.map(([a]) => a.defaultPath);
    expect(ehdotukset).toEqual([kohde, join(juuri, 'kirjanpito-3.penni')]);
    rmSync(join(juuri, 'kirjanpito-2.penni-wal'));
  });
});
