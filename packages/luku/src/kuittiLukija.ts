import { readFile } from 'node:fs/promises';
import { poimiKuittiTekstista } from '@penni/engine';
import { onkoTekstia, pdfTeksti } from './pdfTeksti.js';
import type { KuittiLukija } from './tyypit.js';

const EI_TEKSTIA = {
  ok: false,
  virhe: 'Tiedostossa ei ole tekstikerrosta (kuva tai skannaus).',
  kuva: true,
} as const;

/** JPEG tai PNG sisällön alun perusteella; pdf.js vastaisi niihin englanninkielisellä virheellä. */
function onkoKuva(tavut: Uint8Array): boolean {
  const alkaa = (...alku: number[]) => alku.every((t, i) => tavut[i] === t);
  return alkaa(0xff, 0xd8, 0xff) || alkaa(0x89, 0x50, 0x4e, 0x47);
}

/** iPhonen HEIC-kuva: `ftyp`-otsake ja HEIF-perheen tunnus. Selainmoottori ei osaa purkaa sitä. */
function onkoHeic(tavut: Uint8Array): boolean {
  const otsake = String.fromCharCode(...tavut.subarray(4, 12));
  return /^ftyp(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(otsake);
}

/**
 * Deterministinen kuittilukija: PDF:n tekstikerros → poimiKuittiTekstista. Ei mallia,
 * ei verkkoa. Kuvat ja skannaukset palauttavat ok:false ja `kuva`: täsmäytysnäkymä lukee ne
 * sen jälkeen paikallisella lukumallilla.
 */
export function pdfTekstiLukija(): KuittiLukija {
  return {
    nimi: 'PDF-teksti',
    async lue(tiedosto: string, sisalto?: Uint8Array) {
      const tavut = sisalto ?? new Uint8Array(await readFile(tiedosto));
      if (onkoKuva(tavut)) return EI_TEKSTIA;
      if (onkoHeic(tavut))
        return { ok: false, virhe: 'HEIC-kuvaa ei voi lukea. Tallenna se JPG-kuvana.' };
      const teksti = await pdfTeksti(tavut);
      if (!onkoTekstia(teksti)) return EI_TEKSTIA;
      return poimiKuittiTekstista(teksti);
    },
  };
}
