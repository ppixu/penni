import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TUNNISTE_OTSAKE } from '@penni/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiTunnisteenLisays } from './apiTunniste.js';
import { IstuntoHallinta } from './kirjaIstunto.js';

const IKKUNA = 7;
let hakemisto: string;
let hallinta: IstuntoHallinta;

beforeEach(() => {
  hakemisto = mkdtempSync(join(tmpdir(), 'penni-tunniste-'));
  hallinta = new IstuntoHallinta();
});
afterEach(async () => {
  await hallinta.suljeKaikki();
  rmSync(hakemisto, { recursive: true, force: true });
});

/** Ajaa kuuntelijan ja palauttaa pyyntöön päätyvät otsakkeet. */
function otsakkeet(
  url: string,
  lisa: { webContentsId?: number; frame?: { origin: string } | null } = {},
): Record<string, string> {
  let tulos: Record<string, string> | undefined;
  apiTunnisteenLisays(
    (osoite) => hallinta.tunnisteOsoitteelle(osoite),
    () => IKKUNA,
  )(
    {
      url,
      requestHeaders: { accept: '*/*' },
      webContentsId: IKKUNA,
      frame: { origin: new URL(url).origin },
      ...lisa,
    },
    (vastaus) => {
      tulos = vastaus.requestHeaders;
    },
  );
  if (!tulos) throw new Error('kuuntelija ei vastannut');
  return tulos;
}

describe('apiTunnisteenLisays', () => {
  it('lisää tunnisteen, jolla avoimen kirjan API vastaa', async () => {
    const { osoite } = await hallinta.vaihda(join(hakemisto, 'a.penni'));
    const url = `${osoite}/api/init`;
    expect((await fetch(url)).status).toBe(401);
    const lisatyt = otsakkeet(url);
    expect(lisatyt).toMatchObject({ accept: '*/*' });
    expect((await fetch(url, { headers: lisatyt })).status).toBe(200);
  });

  it('ei anna tunnistetta muille osoitteille eikä sovelluksen tiedostoille', async () => {
    const { osoite } = await hallinta.vaihda(join(hakemisto, 'a.penni'));
    for (const url of [
      'http://127.0.0.1:1/api/init',
      'https://evil.example/api/init',
      `${osoite.replace('127.0.0.1', 'localhost')}/api/init`,
      `${osoite}/assets/index.js`,
      `${osoite}/apidocs`,
    ]) {
      expect(otsakkeet(url), url).not.toHaveProperty(TUNNISTE_OTSAKE);
    }
  });

  it('ei anna tunnistetta muulle ikkunalle eikä vieraalle kehykselle', async () => {
    const { osoite } = await hallinta.vaihda(join(hakemisto, 'a.penni'));
    const url = `${osoite}/api/init`;
    expect(otsakkeet(url, { webContentsId: 8 })).not.toHaveProperty(TUNNISTE_OTSAKE);
    expect(otsakkeet(url, { frame: { origin: 'https://evil.example' } })).not.toHaveProperty(
      TUNNISTE_OTSAKE,
    );
    expect(otsakkeet(url, { frame: { origin: 'null' } })).not.toHaveProperty(TUNNISTE_OTSAKE);
    // Electron antaa nullin, kun kehys on jo poistunut.
    expect(otsakkeet(url, { frame: null })).toHaveProperty(TUNNISTE_OTSAKE);
  });

  it('tunniste on istuntokohtainen; vaihdon aikana vanha sivu saa yhä omansa', async () => {
    const eka = await hallinta.vaihda(join(hakemisto, 'a.penni'));
    const ekaUrl = `${eka.osoite}/api/init`;
    const ekaTunniste = otsakkeet(ekaUrl)[TUNNISTE_OTSAKE];
    let aikana: Record<string, string> = {};
    const toka = await hallinta.vaihda(join(hakemisto, 'b.penni'), async () => {
      aikana = otsakkeet(ekaUrl);
    });
    expect(aikana[TUNNISTE_OTSAKE]).toBe(ekaTunniste);
    const tokaTunniste = otsakkeet(`${toka.osoite}/api/init`)[TUNNISTE_OTSAKE];
    expect(tokaTunniste).toMatch(/^[\w-]{43}$/);
    expect(tokaTunniste).not.toBe(ekaTunniste);
    // Suljetun kirjan portti voi mennä toiselle ohjelmalle: sille ei enää lähetetä tunnistetta.
    expect(otsakkeet(ekaUrl)).not.toHaveProperty(TUNNISTE_OTSAKE);
  });
});
