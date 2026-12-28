import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pdfTekstiLukija } from './kuittiLukija.js';
import { luoTestiPdf } from './testi/luoTestiPdf.js';

let kansio: string;
beforeAll(() => {
  kansio = mkdtempSync(join(tmpdir(), 'luku-kuitti-'));
});
afterAll(() => rmSync(kansio, { recursive: true, force: true }));

describe('pdfTekstiLukija', () => {
  it('lukee digitaalisen kuitin myyjän ja summan', async () => {
    const polku = join(kansio, 'pilvipalvelu.pdf');
    writeFileSync(
      polku,
      luoTestiPdf(['Pilvipalvelu Ltd', 'Date: 04/04/2026', 'Total: 20,00 EUR', 'VAT 25,5%: 4,06']),
    );
    const tulos = await pdfTekstiLukija().lue(polku);
    expect(tulos.ok).toBe(true);
    if (tulos.ok) expect(tulos.kuitti.bruttoSumma).toBe(2000);
  });

  it('palauttaa ok:false kun tekstikerrosta ei ole (kuva tai skannaus)', async () => {
    const polku = join(kansio, 'tyhja.pdf');
    writeFileSync(polku, luoTestiPdf([]));
    const tulos = await pdfTekstiLukija().lue(polku);
    expect(tulos).toEqual({
      ok: false,
      virhe: expect.stringContaining('tekstikerrosta'),
      kuva: true,
    });
  });

  it('tunnistaa valokuvan mallilla luettavaksi ja HEIC-kuvan lukukelvottomaksi', async () => {
    const lue = (...alku: number[]) =>
      pdfTekstiLukija().lue('/ei/levylla', new Uint8Array([...alku, ...Array(50).fill(7)]));
    const kuva = { ok: false, kuva: true, virhe: expect.stringContaining('tekstikerrosta') };
    expect(await lue(0xff, 0xd8, 0xff, 0xe0)).toEqual(kuva);
    expect(await lue(0x89, 0x50, 0x4e, 0x47)).toEqual(kuva);
    const heic = [0, 0, 0, 24, ...new TextEncoder().encode('ftypheic')];
    expect(await lue(...heic)).toEqual({
      ok: false,
      virhe: 'HEIC-kuvaa ei voi lukea. Tallenna se JPG-kuvana.',
    });
  });
});
