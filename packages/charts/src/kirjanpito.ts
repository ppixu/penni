import type { TiliData, Tilikausi } from '@penni/engine';
import { oletusAsetukset, oletusAsetusRivit, oletusTilit } from './kartta.js';
import { pienyrittajanPiilotilit } from './pienyrittaja.js';
import { oletusSuosikit } from './suosikit.js';

/** The decisions the new-book wizard collects (the irreducible Tier-0 set). */
export interface KirjanpitoSyote {
  nimi: string;
  muoto: string; // 'oy' | 'tmi' | 'ay' | 'ky' | 'osk'
  alvVelvollinen: boolean;
  kausiAlkaa: string; // 'YYYY-MM-DD'
  kausiLoppuu: string;
}

/** Seed of a new book; every storage adapter's seed type accepts it. */
export interface KirjanpidonSiemen {
  tilit: TiliData[];
  tilikaudet: Tilikausi[];
  asetukset: Record<string, string>;
}

/**
 * Build a complete book seed from Penni's chart template + the wizard inputs. The same seed goes
 * to the browser's OPFS book and to the desktop's `.penni` file.
 */
export function luoKirjanpidonSiemen(syote: KirjanpitoSyote): KirjanpidonSiemen {
  // 1–2. template settings (nested objects -> JSON strings) with the report layouts folded in —
  //      laadiRaportti reads asetukset[muoto] (0E-3b)
  const asetukset = oletusAsetusRivit();
  // 3. user overrides on top
  asetukset.Nimi = syote.nimi;
  asetukset.muoto = syote.muoto;
  asetukset.AlvVelvollinen = syote.alvVelvollinen ? 'true' : 'false';
  // 4. toiminimelle pienyrittäjän näkymä: kartta pysyy täytenä, harvoin tarvitut tilit piiloon
  //    (muut yritysmuodot tarvitsevat omat pääomatilinsä — niille koko kartta näkyy).
  if (syote.muoto === 'tmi') asetukset.piilotilit = pienyrittajanPiilotilit(oletusTilit);
  // 5. perustarpeiden suosikkitilit (pankki, myynti, tavallisimmat kulut, ALV, yksityistilit)
  //    tilikartan ja tilivalitsimen Suosikit-välilehdelle.
  asetukset.suosikkitilit = oletusSuosikit(syote.muoto, syote.alvVelvollinen).join(',');

  return {
    tilit: oletusTilit as unknown as TiliData[],
    tilikaudet: [{ alkaa: syote.kausiAlkaa, loppuu: syote.kausiLoppuu }],
    asetukset,
  };
}

/** Defaults for the auto-seeded local book (no wizard). Keeps the 2026 fiscal year the existing
 * app + tests assume. */
export const OLETUS_SYOTE: KirjanpitoSyote = {
  nimi: 'Oma kirjanpito',
  muoto: 'oy',
  alvVelvollinen: false,
  kausiAlkaa: '2026-01-01',
  kausiLoppuu: '2026-12-31',
};

/**
 * Tilikausi päättyy alkamisensa jälkeen ja kestää enintään 18 kuukautta (KPL 1:4): viimeinen
 * päivä on ennen päivää, joka on 18 kuukautta alusta. Pelkkää ISO-merkkijonojen vertailua, joten
 * olematon raja (31.2.) käy sellaisenaan.
 */
export function kelvollinenKausi(alkaa: string, loppuu: string): boolean {
  if (!alkaa || !loppuu || loppuu <= alkaa) return false;
  const kuukausi = Number(alkaa.slice(5, 7)) - 1 + 18;
  const vuosi = Number(alkaa.slice(0, 4)) + Math.floor(kuukausi / 12);
  const raja = `${vuosi}-${String((kuukausi % 12) + 1).padStart(2, '0')}${alkaa.slice(7)}`;
  return loppuu < raja;
}

/** Onko arvo kalenterissa oleva päivä muodossa VVVV-KK-PP. */
function onPaiva(arvo: unknown): arvo is string {
  if (typeof arvo !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(arvo)) return false;
  const paiva = new Date(`${arvo}T00:00:00Z`);
  return !Number.isNaN(paiva.getTime()) && paiva.toISOString().startsWith(arvo);
}

/**
 * Tarkistaa epäluotettavan lähettäjän (työpöydän IPC-kutsun) syötteen ja palauttaa siitä vain
 * tunnetut kentät, nimi siistittynä. Virheet ovat käyttäjälle näytettäviä.
 */
export function varmistaKirjanpitoSyote(arvo: unknown): KirjanpitoSyote {
  if (typeof arvo !== 'object' || arvo === null) {
    throw new Error('Uuden kirjanpidon tiedot puuttuvat.');
  }
  const { nimi, muoto, alvVelvollinen, kausiAlkaa, kausiLoppuu } = arvo as Record<string, unknown>;
  if (typeof nimi !== 'string' || nimi.trim() === '') {
    throw new Error('Organisaation nimi puuttuu.');
  }
  if (typeof muoto !== 'string' || !Object.hasOwn(oletusAsetukset.muodot as object, muoto)) {
    throw new Error('Yritysmuotoa ei ole valittu tai se on tuntematon.');
  }
  if (typeof alvVelvollinen !== 'boolean') {
    throw new Error('Tieto arvonlisäverovelvollisuudesta puuttuu.');
  }
  if (!onPaiva(kausiAlkaa) || !onPaiva(kausiLoppuu)) {
    throw new Error('Tilikauden päivämäärä on virheellinen.');
  }
  if (!kelvollinenKausi(kausiAlkaa, kausiLoppuu)) {
    throw new Error('Tilikauden tulee päättyä alkamisen jälkeen ja kestää enintään 18 kuukautta.');
  }
  return { nimi: nimi.trim(), muoto, alvVelvollinen, kausiAlkaa, kausiLoppuu };
}
