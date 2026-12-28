import { describe, expect, it, vi } from 'vitest';
import { type TekoalyRiippuvuudet, tekoalyKasittelijat } from './tekoalySilta.js';

const OSOITE = 'http://127.0.0.1:4321';
const oma = { senderFrame: { url: `${OSOITE}/tekoaly` } };
const vieras = { senderFrame: { url: 'https://example.com/' } };
const PENNI = '/Applications/Penni.app/Contents/MacOS/Penni';

function kasittelijat(muutos: Partial<TekoalyRiippuvuudet> = {}) {
  const showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: ['/Users/a/Kuitit'] }));
  const k = tekoalyKasittelijat({
    annaOsoite: () => OSOITE,
    avoinKirja: () => '/Users/a/oletus.penni',
    komento: [PENNI],
    mas: false,
    valitsin: { showOpenDialog },
    ...muutos,
  });
  return { k, showOpenDialog };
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
