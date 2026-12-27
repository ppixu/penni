import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { KirjaIstunto, asetaWebJuuri } from './kirjaIstunto.js';

const hakemisto = mkdtempSync(join(tmpdir(), 'penni-csp-'));
afterAll(() => rmSync(hakemisto, { recursive: true, force: true }));

describe('työpöydän vastausten suojausotsakkeet', () => {
  it('jokaisessa vastauksessa on tiukka sisältökäytäntö, eikä sovellusta voi kehystää', async () => {
    writeFileSync(join(hakemisto, 'index.html'), '<!doctype html><title>Penni</title>');
    writeFileSync(join(hakemisto, 'tyontekija.js'), 'self.close();');
    asetaWebJuuri(hakemisto);
    const istunto = await KirjaIstunto.avaa(join(hakemisto, 'a.penni'));
    try {
      // Myös työntekijän oma vastaus: sitä koskee sen oma käytäntö, ei sivun.
      for (const polku of ['/', '/tositteet/1', '/tyontekija.js', '/api/init', '/lahdekoodi']) {
        const { headers } = await fetch(istunto.osoite + polku);
        expect(headers.get('x-content-type-options'), polku).toBe('nosniff');
        expect(headers.get('x-frame-options'), polku).toBe('DENY');
        expect(headers.get('referrer-policy'), polku).toBe('no-referrer');
        expect(headers.get('cross-origin-resource-policy'), polku).toBe('same-origin');
        const saannot = Object.fromEntries(
          (headers.get('content-security-policy') ?? '').split('; ').map((s) => {
            const [nimi = '', ...arvot] = s.split(' ');
            return [nimi, arvot.join(' ')];
          }),
        );
        expect(saannot, polku).toMatchObject({
          'default-src': "'none'",
          'script-src': "'self' 'wasm-unsafe-eval'",
          'connect-src': "'self' penni-malli:",
          'base-uri': "'none'",
          'form-action': "'none'",
          'frame-ancestors': "'none'",
        });
      }
    } finally {
      await istunto.sulje();
    }
  });
});
