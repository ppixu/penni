import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { luoTestiPdf } from '@penni/luku/testi';
import { expect, it } from 'vitest';
import { luoMcpPalvelin } from './mcp.js';
import { luoTestikirja } from './testi/kirja.js';

/** Penni.pro:n etusivun esimerkkikuukausi: [päivä, myyjä, summa]. */
const OSTOT = [
  ['03.10', 'Pilvikone Oy', '63,20'],
  ['08.10', 'Datakauppa Oy', '279,00'],
  ['20.10', 'Kuvapankki Lumo Oy', '29,00'],
  ['22.10', 'Pysäköinti Keskusta Oy', '14,40'],
  ['27.10', 'Junamatkat Pohjola Oy', '46,90'],
] as const;

const kuitti = ([pvm, myyja, summa]: (typeof OSTOT)[number]) =>
  luoTestiPdf([
    myyja,
    'Y-tunnus 1234567-1',
    'KUITTI',
    `Päiväys ${pvm}.2026`,
    'Alv 25,5 %',
    `Yhteensä ${summa} EUR`,
  ]);

/** Sivulla kerrottu keskustelu samoilla työkaluilla ja samassa järjestyksessä. */
it('tekoäly valmistelee kuukauden: tiliote, luonnokset, puuttuva kuitti sähköpostista', async () => {
  const kirja = luoTestikirja();
  const kansio = mkdtempSync(join(tmpdir(), 'penni-kuukausi-'));
  mkdirSync(join(kansio, 'kuitit'));
  writeFileSync(
    join(kansio, 'lokakuu.pdf'),
    luoTestiPdf([
      'Tiliote',
      'TESTI OY',
      'Kausi: 01.10.2026 - 31.10.2026',
      'Kirjauspäivä Arvopäivä Saaja/Maksaja Määrä Saldo',
      '30.09.2026 Saldo 1.000,00',
      '03.10 03.10 PILVIKONE OY -63,20 936,80',
      '08.10 08.10 DATAKAUPPA OY -279,00 657,80',
      '20.10 20.10 KUVAPANKKI LUMO OY -29,00 628,80',
      '22.10 22.10 PYSÄKÖINTI KESKUSTA OY -14,40 614,40',
      '27.10 27.10 JUNAMATKAT POHJOLA OY -46,90 567,50',
      '31.10.2026 Saldo 567,50',
    ]),
  );
  for (const osto of OSTOT.slice(0, 4))
    writeFileSync(join(kansio, 'kuitit', `${osto[1]}.pdf`), kuitti(osto));

  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'testi', version: '1' });
  await Promise.all([luoMcpPalvelin({ kirja, kansiot: [kansio] }).connect(b), client.connect(a)]);
  const kutsu = async (name: string, args: Record<string, unknown>) => {
    const [osa] = (await client.callTool({ name, arguments: args })).content as { text: string }[];
    return JSON.parse(osa?.text ?? 'null');
  };

  // Tiliote luettu, 5 ostoa. 5 luonnosta tehty, 4 kuittia liitetty.
  const tiliote = await kutsu('tiliote', {
    polku: 'lokakuu.pdf',
    kuittikansio: 'kuitit',
    luonnokset: true,
  });
  expect(tiliote.rivit).toHaveLength(5);
  expect(tiliote.rivit.filter((r: { luonnos?: number }) => r.luonnos)).toHaveLength(5);
  expect(tiliote.rivit.filter((r: { kuittiLiitetty?: boolean }) => r.kuittiLiitetty)).toHaveLength(
    4,
  );

  // Kuitillisilla luonnoksilla on kuitin alv, kuitittomalla ei vähennystä. Rahat sentteinä.
  const vero = async (id: number) => {
    const { viennit } = await kutsu('tosite', { id });
    return viennit.map((v: { debet: { sentit: number }; alvKoodi: number }) => [
      v.debet.sentit,
      v.alvKoodi,
    ]);
  };
  const verot = await Promise.all(tiliote.rivit.map((r: { luonnos: number }) => vero(r.luonnos)));
  expect(verot).toEqual([
    [
      [5036, 21],
      [1284, 221],
      [0, 0],
    ],
    [
      [22231, 21],
      [5669, 221],
      [0, 0],
    ],
    [
      [2311, 21],
      [589, 221],
      [0, 0],
    ],
    [
      [1147, 21],
      [293, 221],
      [0, 0],
    ],
    [
      [4690, 0],
      [0, 0],
    ],
  ]);

  // Uusi ajo ei luo mitään eikä väitä luonnoksia kirjatuiksi.
  const uudelleen = await kutsu('tiliote', {
    polku: 'lokakuu.pdf',
    kuittikansio: 'kuitit',
    luonnokset: true,
  });
  expect(uudelleen.luonnokset).toEqual([]);
  expect(uudelleen.lukumaarat).toMatchObject({ joKirjattu: 0, luonnosOlemassa: 5 });
  expect(uudelleen.rivit.every((r: { kirjattu: boolean }) => !r.kirjattu)).toBe(true);

  const kausi = { alkaen: '2026-10-01', loppuen: '2026-10-31' };
  const { tositteet } = await kutsu('puuttuvat_kuitit', kausi);
  expect(tositteet).toMatchObject([{ pvm: '2026-10-27' }]);
  expect(JSON.stringify(tositteet[0].haku)).toMatch(/junamatkat/i);

  // Tekoäly tallentaa sähköpostista löytyneen kuitin kansioon ja liittää sen luonnokseen.
  writeFileSync(join(kansio, 'kuitit', 'juna.pdf'), kuitti(OSTOT[4]));
  const liite = await kutsu('liite_lisays', { tosite: tositteet[0].id, polku: 'kuitit/juna.pdf' });
  expect(liite.id).toBeGreaterThan(0);
  expect(liite).toMatchObject({ alvTaytetty: [25.5], huomautus: null });
  expect(await vero(tositteet[0].id)).toEqual([
    [3737, 21],
    [953, 221],
    [0, 0],
  ]);
  expect((await kutsu('puuttuvat_kuitit', kausi)).tositteet).toEqual([]);

  // Kaikki ovat yhä luonnoksia: kirjaus jää käyttäjälle.
  const luonnokset = await kutsu('tositteet_haku', { bucket: 'luonnos' });
  expect(luonnokset.lukumaara).toBe(5);
  expect((await kutsu('tositteet_haku', { bucket: 'kirjanpidossa' })).lukumaara).toBe(0);
});

it('tekoäly vaihtaa vain tilin: kuitin alv säilyy, ja pelkkä verokanta on kotimaan osto', async () => {
  const kirja = luoTestikirja();
  const kansio = mkdtempSync(join(tmpdir(), 'penni-kuukausi-'));
  mkdirSync(join(kansio, 'kuitit'));
  writeFileSync(
    join(kansio, 'lokakuu.pdf'),
    luoTestiPdf([
      'Tiliote',
      'Kausi: 01.10.2026 - 31.10.2026',
      'Kirjauspäivä Arvopäivä Saaja/Maksaja Määrä Saldo',
      '30.09.2026 Saldo 1.000,00',
      '03.10 03.10 PILVIKONE OY -63,20 936,80',
      '27.10 27.10 JUNAMATKAT POHJOLA OY -46,90 889,90',
      '31.10.2026 Saldo 889,90',
    ]),
  );
  writeFileSync(join(kansio, 'kuitit', 'pilvi.pdf'), kuitti(OSTOT[0]));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'testi', version: '1' });
  await Promise.all([luoMcpPalvelin({ kirja, kansiot: [kansio] }).connect(b), client.connect(a)]);
  const kutsu = async (name: string, args: Record<string, unknown>) => {
    const [osa] = (await client.callTool({ name, arguments: args })).content as { text: string }[];
    return JSON.parse(osa?.text ?? 'null');
  };
  const { rivit } = await kutsu('tiliote', {
    polku: 'lokakuu.pdf',
    kuittikansio: 'kuitit',
    luonnokset: true,
    rivit: [
      { nro: 1, tili: 7300 },
      { nro: 2, tili: 7200, alvProsentti: 13.5 },
    ],
  });
  const viennit = async (id: number) =>
    (await kutsu('tosite', { id })).viennit.map(
      (v: { tili: number; debet: { sentit: number }; alvKoodi: number; alvProsentti: number }) => [
        v.tili,
        v.debet.sentit,
        v.alvKoodi,
        v.alvProsentti,
      ],
    );
  expect((await viennit(rivit[0].luonnos)).slice(0, 2)).toEqual([
    [7300, 5036, 21, 25.5],
    [expect.any(Number), 1284, 221, 25.5],
  ]);
  expect((await viennit(rivit[1].luonnos)).slice(0, 2)).toEqual([
    [7200, 4132, 21, 13.5],
    [expect.any(Number), 558, 221, 13.5],
  ]);
});
