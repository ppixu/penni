import { describe, expect, it, vi } from 'vitest';
import { rajaaKayttoluvat } from './kayttoluvat.js';

const OMA = 'http://127.0.0.1:4321';

type Pyynto = (wc: unknown, lupa: string, vastaa: (ok: boolean) => void, tiedot: object) => void;
type Tarkistus = (wc: unknown, lupa: string, alkupera: string) => boolean;

function kasittelijat(osoite: string | null = OMA) {
  const istunto = { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() };
  rajaaKayttoluvat(istunto as never, () => osoite);
  const pyynto = istunto.setPermissionRequestHandler.mock.calls[0]?.[0] as Pyynto;
  const tarkistus = istunto.setPermissionCheckHandler.mock.calls[0]?.[0] as Tarkistus;
  return {
    pyyda(lupa: string, requestingUrl: string): boolean {
      const vastaa = vi.fn();
      pyynto(null, lupa, vastaa, { requestingUrl });
      expect(vastaa).toHaveBeenCalledOnce();
      return vastaa.mock.calls[0]?.[0] as boolean;
    },
    tarkista: (lupa: string, alkupera: string) => tarkistus(null, lupa, alkupera),
  };
}

describe('rajaaKayttoluvat', () => {
  it('sallii sovelluksen omalle sivulle vain leikepöydälle kopioinnin', () => {
    const k = kasittelijat();
    expect(k.pyyda('clipboard-sanitized-write', `${OMA}/alv`)).toBe(true);
    expect(k.tarkista('clipboard-sanitized-write', `${OMA}/`)).toBe(true);
    for (const lupa of [
      'media',
      'geolocation',
      'notifications',
      'clipboard-read',
      'display-capture',
      'fullscreen',
      'openExternal',
      'fileSystem',
      'hid',
      'usb',
      'unknown',
    ]) {
      expect(k.pyyda(lupa, `${OMA}/`), lupa).toBe(false);
      expect(k.tarkista(lupa, `${OMA}/`), lupa).toBe(false);
    }
  });

  it('ei salli vieraalle alkuperälle mitään', () => {
    const k = kasittelijat();
    for (const url of ['https://evil.example/', 'http://127.0.0.1:1/', 'null', '']) {
      expect(k.pyyda('clipboard-sanitized-write', url), url).toBe(false);
      expect(k.tarkista('clipboard-sanitized-write', url), url).toBe(false);
    }
    // Ilman avointa kirjaa omaa sivua ei ole.
    expect(kasittelijat(null).tarkista('clipboard-sanitized-write', OMA)).toBe(false);
  });
});
