import { verokausiHistoria, viimeisinIlmoitettu } from '@/alv/alvKaudet';
import { kojelaudanHuomiot } from '@/kojelauta/huomiot';
import { kiinnitaTanaan, paikallinenTanaan } from '@/lib/tanaan';
import { afterEach, describe, expect, it } from 'vitest';
import { kaynnistaDemo } from './kaynnistaDemo.js';
import { DEMO_PAIVA } from './tila.js';

afterEach(() => kiinnitaTanaan(null));

describe('demon päivä', () => {
  it('on tilikaudella ja viimeisen tositteen jälkeen, eikä alv-ilmoitus ole myöhässä', async () => {
    const { client } = await kaynnistaDemo();
    const tanaan = paikallinenTanaan();
    expect(tanaan).toBe(DEMO_PAIVA);

    const { asetukset, tilikaudet } = await client.haeInit();
    expect(tilikaudet.some((k) => k.alkaa <= tanaan && tanaan <= k.loppuu)).toBe(true);
    for (const bucket of ['kirjanpidossa', 'luonnos'] as const) {
      for (const t of await client.listaaTositteet({ bucket })) {
        expect(t.pvm <= tanaan, `${t.pvm} ${t.otsikko}`).toBe(true);
      }
    }

    const huomiot = kojelaudanHuomiot({
      tanaan,
      asetukset,
      tilikaudet,
      kausiKk: verokausiHistoria(asetukset),
      alvIlmoitettuAsti: viimeisinIlmoitettu(asetukset.AlvIlmoitettu, []),
      luonnoksia: 3,
      puuttuviaKuitteja: 0,
      vastaavaa: 0,
      vastattavaa: 0,
    });
    expect(huomiot.map((h) => h.avain)).toEqual(['alv', 'luonnokset']);
  });
});
