import { TositeTyyppi } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { luoPalvelin } from '@penni/server';
import { createMemoryStorage } from '@penni/storage-memory';
import { describe, expect, it } from 'vitest';
import { HttpClient } from './HttpClient.js';
import { CLIENT_CONFORMANCE_SEED } from './conformance.js';
import { injectFetcher } from './test/injectFetcher.js';

const AIKA = '2026-06-01T00:00:00.000Z';

function ymparisto() {
  const storage = createMemoryStorage(CLIENT_CONFORMANCE_SEED);
  const app = luoPalvelin(storage, { kello: () => AIKA });
  const client = new HttpClient({ baseUrl: 'http://kp.local', api: injectFetcher(app) });
  return { storage, client };
}

describe('HttpClient – kirjassa jo oleva liian suuri summa', () => {
  it.each([1e18, 1e300])(
    '%s senttiä: lista ja tosite aukeavat, poisto onnistuu',
    async (sentit) => {
      const { storage, client } = ymparisto();
      const vienti = { pvm: '2026-06-01', alvKoodi: 0, alvProsentti: 0, tyyppi: 0 };
      // Vanha versio (tai tuonti) on voinut tallentaa summan ennen rajoja: suoraan varastoon.
      const rikki = await storage.saveTosite(
        {
          pvm: '2026-06-01',
          tyyppi: TositeTyyppi.MENO,
          tila: 100,
          sarja: '',
          tunniste: 1,
          viennit: [
            { ...vienti, tili: 1900, debet: sentit as Cents, kredit: 0 as Cents },
            { ...vienti, tili: 3000, debet: 0 as Cents, kredit: sentit as Cents },
          ],
        },
        { aika: AIKA },
      );
      const lista = await client.listaaTositteet({ bucket: 'kirjanpidossa' });
      expect(lista.map((t) => t.id)).toEqual([rikki.id]);
      await client.listaaViennit({});
      await client.haeSaldot({ pvm: '2026-06-30' });

      const avattu = await client.haeTosite(rikki.id);
      expect((avattu?.viennit[0]?.debet ?? 0) / sentit).toBeCloseTo(1, 10);
      if (!avattu) throw new Error('tosite puuttuu');
      await expect(client.paivitaTosite(rikki.id, { ...avattu })).rejects.toBeTruthy();
      expect(await storage.getTosite(rikki.id)).toEqual(rikki);

      await client.poistaTosite(rikki.id);
      expect(await client.listaaTositteet({ bucket: 'kirjanpidossa' })).toEqual([]);
    },
  );
});
