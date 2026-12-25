import { TositeTila } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { env, luoTestikirja } from '../testi/kirja.js';
import { luonnosMuokkaus, luonnosPoisto } from './luonnosMuokkaus.js';

/** Testikirjan luonnos (Puhelinlasku) ja kirjattu myynti. */
async function kirja() {
  const { client, storage } = await luoTestikirja('agentti:testi');
  const [luonnos] = await client.listaaTositteet({ bucket: 'luonnos' });
  const [kirjattu] = await client.listaaTositteet({ bucket: 'kirjanpidossa' });
  if (!luonnos || !kirjattu) throw new Error('testikirja');
  return { client, storage, luonnos, kirjattu };
}

describe('luonnos_muokkaus', () => {
  it('changes only the given fields, keeps the draft state and logs the agent', async () => {
    const { client, storage, luonnos } = await kirja();
    await luonnosMuokkaus.suorita(client, { id: luonnos.id, otsikko: 'Korjattu' }, env);
    const t = await client.haeTosite(luonnos.id);
    expect(t).toMatchObject({ otsikko: 'Korjattu', tila: TositeTila.LUONNOS, tunniste: 0 });
    expect(t?.viennit.map((v) => [v.tili, v.debet, v.kredit])).toEqual(
      luonnos.viennit.map((v) => [v.tili, v.debet, v.kredit]),
    );
    expect((await storage.getLoki(luonnos.id)).at(-1)?.lahde).toBe('agentti:testi');
  });

  it('moves the entries with the voucher date', async () => {
    const { client, luonnos } = await kirja();
    await luonnosMuokkaus.suorita(client, { id: luonnos.id, pvm: '2026-03-09' }, env);
    const t = await client.haeTosite(luonnos.id);
    expect(t?.viennit.every((v) => v.pvm === '2026-03-09')).toBe(true);
  });

  it('replaces the entries but keeps the bank name of an unchanged bank entry', async () => {
    const { client, luonnos } = await kirja();
    await client.paivitaTosite(luonnos.id, {
      ...luonnos,
      viennit: luonnos.viennit.map((v) => (v.tili === 1900 ? { ...v, selite: 'OPERAATTORI' } : v)),
    });
    const viennit = [
      { tili: 3000, debet: 2550, kredit: 0 },
      { tili: 1900, debet: 0, kredit: 2550 },
    ];
    await luonnosMuokkaus.suorita(client, { id: luonnos.id, viennit }, env);
    const t = await client.haeTosite(luonnos.id);
    expect(t?.viennit.map((v) => v.tili)).toEqual([3000, 1900]);
    expect(t?.viennit[1]?.selite).toBe('OPERAATTORI');
  });

  it('refuses a booked voucher, a missing one and an unknown account', async () => {
    const { client, luonnos, kirjattu } = await kirja();
    const muokkaa = (syote: object) => luonnosMuokkaus.suorita(client, syote, env);
    await expect(muokkaa({ id: kirjattu.id, otsikko: 'x' })).rejects.toMatchObject({
      koodi: 'LUONNOSVAIN',
    });
    await expect(muokkaa({ id: 999, otsikko: 'x' })).rejects.toMatchObject({
      koodi: 'EITOSITETTA',
    });
    const viennit = [
      { tili: 1234, debet: 100, kredit: 0 },
      { tili: 1900, debet: 0, kredit: 100 },
    ];
    await expect(muokkaa({ id: luonnos.id, viennit })).rejects.toMatchObject({
      koodi: 'TILIPUUTTUU',
    });
  });
});

describe('luonnos_poisto', () => {
  it('soft-deletes a draft and refuses a booked voucher', async () => {
    const { client, luonnos, kirjattu } = await kirja();
    await luonnosPoisto.suorita(client, { id: luonnos.id }, env);
    expect(await client.listaaTositteet({ bucket: 'luonnos' })).toEqual([]);
    expect((await client.listaaTositteet({ bucket: 'poistetut' })).map((t) => t.id)).toEqual([
      luonnos.id,
    ]);
    await expect(luonnosPoisto.suorita(client, { id: kirjattu.id }, env)).rejects.toMatchObject({
      koodi: 'LUONNOSVAIN',
    });
    expect((await client.haeTosite(kirjattu.id))?.tila).toBe(TositeTila.KIRJANPIDOSSA);
  });
});
