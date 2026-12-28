import type { TekoalyTiedot } from '@penni/tuonti';
import { dialog, ipcMain } from 'electron';
import { type IpcLahettaja, tarkistaLahettaja } from './ipcRajaus.js';
import { muistavaDialogi } from './muistavaDialogi.js';
import type { Valitsin } from './tasmaysSilta.js';

export interface TekoalyRiippuvuudet {
  /** Avoimen kirjan paikallisen palvelimen osoite — ainoa alkuperä jolta kutsut hyväksytään. */
  annaOsoite: () => string | null | undefined;
  /** Avoimen kirjan polku, myös sisäisen oletuskirjan. */
  avoinKirja: () => string | null;
  /** Sovelluksen binääri ja kehityksessä myös skripti. */
  komento: readonly string[];
  mas: boolean;
  valitsin: Valitsin;
}

/** Levykuvalta tai Gatekeeperin väliaikaisesta kopiosta ajetun sovelluksen polku ei ole pysyvä. */
const katoavaSijainti = (binaari: string): boolean =>
  binaari.startsWith('/Volumes/') || binaari.includes('/AppTranslocation/');

/**
 * Tekoäly-sivun IPC-käsittelijät. Sivu saa vain polut, joista se kokoaa kopioitavan komennon:
 * Penni ei itse muuta minkään tekoälyohjelman asetuksia.
 */
export function tekoalyKasittelijat(r: TekoalyRiippuvuudet) {
  return {
    tiedot(tapahtuma: IpcLahettaja): TekoalyTiedot {
      tarkistaLahettaja(tapahtuma, r.annaOsoite());
      const kirja = r.avoinKirja();
      if (kirja === null) throw new Error('Kirjanpitoa ei ole auki.');
      const este = r.mas ? 'appstore' : katoavaSijainti(r.komento[0] ?? '') ? 'sijainti' : null;
      return { komento: [...r.komento], kirja, este };
    },
    async valitseKansio(tapahtuma: IpcLahettaja): Promise<string | null> {
      tarkistaLahettaja(tapahtuma, r.annaOsoite());
      const valinta = await r.valitsin.showOpenDialog({
        title: 'Valitse kuittikansio tekoälylle',
        properties: ['openDirectory'],
      });
      return valinta.canceled ? null : (valinta.filePaths[0] ?? null);
    },
  };
}

/** Rekisteröi Tekoäly-sivun IPC-kanavat. Kutsutaan kerran käynnistyksessä. */
export function rekisteroiTekoaly(r: Omit<TekoalyRiippuvuudet, 'valitsin'>): void {
  const k = tekoalyKasittelijat({ ...r, valitsin: muistavaDialogi(dialog) });
  ipcMain.handle('tekoaly:tiedot', (t) => k.tiedot(t));
  ipcMain.handle('tekoaly:valitseKansio', (t) => k.valitseKansio(t));
}
