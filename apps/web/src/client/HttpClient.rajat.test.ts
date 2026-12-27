import { alvVirheViesti, laskuVirheViesti } from '@/app/kysely';
import { tallennusVirhe } from '@/editori/useTositeTallennus';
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

describe('HttpClient – virhe ilman koodia', () => {
  it('skeeman hylkäämä luku saa oman koodin ja suomenkielisen viestin, ei tilikausivirhettä', async () => {
    const { client } = ymparisto();
    const lasku = client.tallennaMyyntilasku({
      pvm: '2026-06-01',
      rivit: [{ myyntiKpl: 1e12, aNetto: 10, alvKoodi: 0, alvProsentti: 0 }],
    });
    const virhe = await lasku.catch((e: unknown) => e);
    expect(virhe).toMatchObject({ code: 'EPAKELPO_SYOTE' });
    for (const viesti of [laskuVirheViesti(virhe), tallennusVirhe(virhe), alvVirheViesti(virhe)])
      expect(viesti).toMatch(/virheellinen tai .*liian suuri/);
  });

  it('palvelinvirhe ei näytä tilikausivirheeltä', async () => {
    const client = new HttpClient({
      baseUrl: 'http://kp.local',
      api: async () => ({ status: 500, body: {}, headers: new Headers() }),
    });
    await expect(client.haeInit()).rejects.toMatchObject({ code: 'TUNTEMATON' });
  });
});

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
      await expect(client.paivitaTosite(rikki.id, { ...avattu })).rejects.toMatchObject({
        code: 'EPAKELPO_SYOTE',
      });
      expect(await storage.getTosite(rikki.id)).toEqual(rikki);

      await client.poistaTosite(rikki.id);
      expect(await client.listaaTositteet({ bucket: 'kirjanpidossa' })).toEqual([]);
    },
  );
});
