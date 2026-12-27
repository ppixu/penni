import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type IncomingHttpHeaders, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemoryStorage } from '@penni/storage-memory';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TUNNISTE_OTSAKE, luoPalvelin } from './index.js';

const TUNNISTE = 'testitunniste-1234567890';
const hakemisto = mkdtempSync(join(tmpdir(), 'penni-suoja-'));
writeFileSync(join(hakemisto, 'index.html'), '<!doctype html><title>Penni</title>');

let app: FastifyInstance;
let portti: number;

beforeAll(async () => {
  app = luoPalvelin(createMemoryStorage(), {
    apiEtuliite: '/api',
    staattinenHakemisto: hakemisto,
    paikallinenSuoja: { tunniste: TUNNISTE, otsakkeet: { 'x-content-type-options': 'nosniff' } },
  });
  // Oikea kuuntelija: Host-tarkistus vertaa porttia, johon yhteys todella tuli.
  portti = Number(new URL(await app.listen({ port: 0, host: '127.0.0.1' })).port);
});
afterAll(async () => {
  await app.close();
  rmSync(hakemisto, { recursive: true, force: true });
});

/** node:http eikä fetch: fetch ei anna asettaa Host-otsaketta. */
function hae(
  polku: string,
  otsakkeet: Record<string, string> = {},
  metodi = 'GET',
  runko?: string,
): Promise<{ status: number; runko: string; otsakkeet: IncomingHttpHeaders }> {
  return new Promise((valmis, virhe) => {
    const pyynto = request(
      { host: '127.0.0.1', port: portti, path: polku, method: metodi, headers: otsakkeet },
      (vastaus) => {
        let teksti = '';
        vastaus.on('data', (pala) => {
          teksti += String(pala);
        });
        vastaus.on('end', () =>
          valmis({ status: vastaus.statusCode ?? 0, runko: teksti, otsakkeet: vastaus.headers }),
        );
      },
    );
    pyynto.on('error', virhe);
    pyynto.end(runko);
  });
}

const OIKEA = { [TUNNISTE_OTSAKE]: TUNNISTE };

describe('luoPalvelin — paikallinenSuoja', () => {
  it('vastaa api-pyyntöön, jossa on oikea tunniste', async () => {
    expect((await hae('/api/init', OIKEA)).status).toBe(200);
  });

  it.each([
    ['puuttuva', {}],
    ['väärä', { [TUNNISTE_OTSAKE]: 'x'.repeat(TUNNISTE.length) }],
    ['eripituinen', { [TUNNISTE_OTSAKE]: `${TUNNISTE}x` }],
  ])('hylkää api-pyynnön: %s tunniste', async (_nimi, otsakkeet) => {
    const vastaus = await hae('/api/init', otsakkeet);
    expect(vastaus.status).toBe(401);
    expect(JSON.parse(vastaus.runko)).toMatchObject({ koodi: 'EI_TUNNISTETTA' });
    expect(vastaus.runko).not.toContain(TUNNISTE);
  });

  it.each(['/%61pi/init', '/api/%69nit', '/api/init?x=/app.js', '/api/olematon', '/api'])(
    'ei ohitu polun kirjoitusasulla %s',
    async (polku) => {
      expect((await hae(polku)).status).toBe(401);
    },
  );

  it('hylätty kirjoitus ei muuta kirjaa', async () => {
    const runko = JSON.stringify({ Nimi: 'Muutettu' });
    const json = { 'content-type': 'application/json' };
    expect((await hae('/api/asetukset', json, 'PATCH', runko)).status).toBe(401);
    expect(
      (await hae('/api/asetukset', { ...json, ...OIKEA, host: 'evil.example' }, 'PATCH', runko))
        .status,
    ).toBe(403);
    expect((await hae('/api/asetukset', OIKEA)).runko).not.toContain('Muutettu');
  });

  it('hylkää väärän Host-otsakkeen kaikilta poluilta, vaikka tunniste olisi oikein', async () => {
    for (const host of [
      `evil.example:${portti}`,
      `localhost:${portti}`,
      '127.0.0.1',
      `127.0.0.1:${portti + 1}`,
      `127.0.0.1:${portti}.evil.example`,
    ]) {
      expect((await hae('/api/init', { ...OIKEA, host })).status, host).toBe(403);
      expect((await hae('/', { host })).status, host).toBe(403);
      expect((await hae('/lahdekoodi', { host })).status, host).toBe(403);
    }
  });

  it('hylkää vieraan Origin-otsakkeen ja hyväksyy oman', async () => {
    for (const origin of ['http://evil.example', 'null', `http://127.0.0.1:${portti + 1}`]) {
      expect((await hae('/api/init', { ...OIKEA, origin })).status, origin).toBe(403);
    }
    const oma = await hae('/api/init', { ...OIKEA, origin: `http://127.0.0.1:${portti}` });
    expect(oma.status).toBe(200);
  });

  it('sovelluksen omat tiedostot latautuvat ilman tunnistetta, ja otsakkeet tulevat kaikkeen', async () => {
    for (const [polku, status] of [
      ['/', 200],
      ['/tositteet/1', 200],
      ['/api/init', 401],
    ] as const) {
      const vastaus = await hae(polku);
      expect(vastaus.status, polku).toBe(status);
      expect(vastaus.otsakkeet['x-content-type-options'], polku).toBe('nosniff');
    }
  });

  it('vaatii api-etuliitteen ja tunnisteen', () => {
    expect(() =>
      luoPalvelin(createMemoryStorage(), { paikallinenSuoja: { tunniste: TUNNISTE } }),
    ).toThrow(/apiEtuliit/);
    expect(() =>
      luoPalvelin(createMemoryStorage(), {
        apiEtuliite: '/api',
        paikallinenSuoja: { tunniste: '' },
      }),
    ).toThrow(/tunniste/);
  });

  it('ilman valintaa palvelin toimii kuten ennen (itse ylläpidetty palvelin)', async () => {
    const avoin = luoPalvelin(createMemoryStorage());
    const vastaus = await avoin.inject({ url: '/init', headers: { host: 'penni.example' } });
    expect(vastaus.statusCode).toBe(200);
    await avoin.close();
  });
});
