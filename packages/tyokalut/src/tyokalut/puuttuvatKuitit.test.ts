import type { KpClient } from '@penni/asiakas';
import { TositeTila, TositeTyyppi, type TositeVienti } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { lueTyokalut, muutLueTyokalut } from '../rekisteri.js';
import { c, env, luoTestikirja } from '../testi/kirja.js';
import { puuttuvatKuitit } from './puuttuvatKuitit.js';

function vienti(tili: number, debet: number, kredit: number, pvm: string): TositeVienti {
  return { tili, debet: c(debet), kredit: c(kredit), pvm, alvKoodi: 0, alvProsentti: 0 };
}

async function meno(client: KpClient, pvm: string, otsikko: string, kumppani?: number) {
  return client.luoTosite({
    pvm,
    tyyppi: TositeTyyppi.MENO,
    sarja: '',
    otsikko,
    tila: TositeTila.LUONNOS,
    ...(kumppani !== undefined ? { kumppani } : {}),
    viennit: [vienti(4000, 123456, 0, pvm), vienti(1900, 0, 123456, pvm)],
  });
}

interface Tulos {
  lukumaara: number;
  tositteet: Record<string, unknown>[];
}
const aja = (client: KpClient, syote: unknown = {}) =>
  puuttuvatKuitit.suorita(client, syote, env) as Promise<Tulos>;

describe('puuttuvat_kuitit', () => {
  it('on agenttien työkalu, ei Kysy-avustajan', () => {
    expect(muutLueTyokalut).toContain(puuttuvatKuitit);
    expect(lueTyokalut).not.toContain(puuttuvatKuitit);
  });

  it('listaa kuluvan tilikauden menot ilman liitettä, luonnokset ja kirjatut', async () => {
    const { client } = await luoTestikirja();
    const { id: hetzner } = await client.tallennaKumppani({ nimi: 'Hetzner Online GmbH' });
    const t = await meno(client, '2026-04-03', 'Kuitti 123 palvelin', hetzner);
    await client.muutaTila(t.id, 100);
    const tulos = await aja(client);
    expect(tulos).toMatchObject({ alkaen: '2026-01-01', loppuen: '2026-12-31', lukumaara: 2 });
    // myynti (id 1) ei odota kuittia
    expect(tulos.tositteet[0]).toMatchObject({
      otsikko: 'Puhelinlasku',
      kumppani: null,
      tila: 'luonnos',
      haku: { sanat: ['Puhelinlasku'], summa: ['25,50', '25.50'] },
    });
    expect(tulos.tositteet[1]).toEqual({
      id: t.id,
      pvm: '2026-04-03',
      otsikko: 'Kuitti 123 palvelin',
      kumppani: 'Hetzner Online GmbH',
      summa: { sentit: 123456, eur: expect.any(String) },
      tila: 'kirjattu',
      haku: {
        sanat: ['Hetzner', 'Online', 'palvelin'],
        summa: ['1234,56', '1234.56'],
        alkaen: '2026-03-24',
        loppuen: '2026-04-08',
      },
    });
  });

  it('jättää pois tositteet, joilla on liite', async () => {
    const { client } = await luoTestikirja();
    await client.lisaaLiite({
      tosite: 2,
      nimi: 'kuitti.pdf',
      tyyppi: 'application/pdf',
      luotu: env.aika,
      data: new Uint8Array([1]),
    });
    expect((await aja(client)).tositteet).toEqual([]);
  });

  it('rajaa päivillä ja kertoo, jos rivejä karsittiin', async () => {
    const { client } = await luoTestikirja();
    await meno(client, '2026-04-03', 'A-palvelu');
    await meno(client, '2026-05-03', 'B-palvelu');
    const huhti = await aja(client, { alkaen: '2026-04-01', loppuen: '2026-04-30' });
    expect(huhti.lukumaara).toBe(1);
    expect(await aja(client, { raja: 1 })).toMatchObject({ lukumaara: 3, rajattu: true });
  });
});
