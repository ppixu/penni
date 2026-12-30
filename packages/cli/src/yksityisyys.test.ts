import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { InProcessClient } from '@penni/asiakas';
import { type Cents, TositeTyyppi, type TositeVienti } from '@penni/engine';
import { luoTestiPdf } from '@penni/luku/testi';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { type McpAsetukset, luoMcpPalvelin } from './mcp.js';
import { suorita } from './suorita.js';
import { io } from './testi/io.js';
import { luoTestikirja, siemennaTositteet } from './testi/kirja.js';

const PALKKA = 345678;
const PVM = '2026-02-10';

function vienti(tili: number, sentit: number, selite?: string): TositeVienti {
  return {
    tili,
    debet: Math.max(sentit, 0) as Cents,
    kredit: Math.max(-sentit, 0) as Cents,
    pvm: PVM,
    alvKoodi: 0,
    alvProsentti: 0,
    ...(selite !== undefined ? { selite } : {}),
  };
}

const TILIOTE = [
  'Tiliote',
  'TESTI OY',
  'Kausi: 01.02.2026 - 28.02.2026',
  'Kirjauspäivä Arvopäivä Saaja/Maksaja Määrä Saldo',
  '31.01.2026 Saldo 5.000,00',
  '10.02 10.02 MEIKÄLÄINEN MATTI -3.456,78 1.543,22',
  '16.02 16.02 PILVIPALVELU -20,00 1.523,22',
  '28.02.2026 Saldo 1.523,22',
];

describe('MCP:n yksityisyyssuoja', () => {
  let kirja: string;
  let kansio: string;
  const id: Record<string, number> = {};

  async function kirjassa<T>(teko: (client: InProcessClient) => Promise<T>): Promise<T> {
    const storage = createSqliteStorage({}, { tiedosto: kirja });
    try {
      return await teko(new InProcessClient(storage, () => '2026-08-15T12:00:00.000Z'));
    } finally {
      storage.close();
    }
  }

  beforeEach(async () => {
    kirja = luoTestikirja();
    await siemennaTositteet(kirja);
    kansio = mkdtempSync(join(tmpdir(), 'penni-suoja-'));
    writeFileSync(join(kansio, 'helmikuu.pdf'), luoTestiPdf(TILIOTE));
    await kirjassa(async (client) => {
      await client.paivitaAsetukset({
        PalkatTyontekijat: JSON.stringify([
          { id: 'a', nimi: 'Matti Juhani Meikäläinen', hetu: '010190-999X' },
        ]),
      });
      const luo = async (
        avain: string,
        tyyppi: number,
        otsikko: string,
        viennit: TositeVienti[],
        kumppani?: number,
        tila = 100,
      ) => {
        const t = await client.luoTosite({
          pvm: PVM,
          tyyppi,
          sarja: '',
          otsikko,
          tila,
          viennit,
          ...(kumppani !== undefined ? { kumppani } : {}),
        });
        id[avain] = t.id;
      };
      const liita = (tosite: number, nimi: string) =>
        client.lisaaLiite({
          tosite,
          nimi,
          tyyppi: 'application/pdf',
          luotu: '2026-02-10T00:00:00.000Z',
          data: new Uint8Array([1, 2, 3]),
        });
      await luo('palkka', TositeTyyppi.PALKKA, 'Palkat helmikuu', [
        vienti(5000, PALKKA, 'Palkat / Matti Juhani Meikäläinen'),
        vienti(1930, -PALKKA, 'Nettopalkka / Matti Juhani Meikäläinen'),
      ]);
      await liita(id.palkka as number, 'palkkalaskelma-meikalainen.pdf');
      await luo(
        'kasinPalkka',
        TositeTyyppi.MENO,
        'Palkka Matille',
        [vienti(5000, PALKKA + 1), vienti(1930, -PALKKA - 1)],
        undefined,
        50,
      );
      await luo(
        'kulut',
        TositeTyyppi.MENO,
        'Kulukorvaus Matti Meikäläinen',
        [vienti(4010, 4200, 'MEIKÄLÄINEN MATTI'), vienti(1930, -4200)],
        undefined,
        50,
      );
      const virtanen = await client.tallennaKumppani({ nimi: 'Liisa Virtanen' });
      const yritys = await client.tallennaKumppani({ nimi: 'Asiakas Oy' });
      await luo(
        'yksityinen',
        TositeTyyppi.TULO,
        'Lasku Liisa Virtanen',
        [vienti(1930, 5000), vienti(3010, -5000)],
        virtanen.id,
      );
      await liita(id.yksityinen as number, 'lasku-virtanen-liisa.pdf');
      await luo(
        'yritys',
        TositeTyyppi.TULO,
        'Lasku Asiakas Oy',
        [vienti(1930, 6000), vienti(3010, -6000)],
        yritys.id,
      );
    });
  });

  async function kutsuja(lisa: Partial<McpAsetukset> = {}) {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'testi', version: '1' });
    const palvelin = luoMcpPalvelin({ kirja, kansiot: [kansio], ...lisa });
    await Promise.all([palvelin.connect(b), client.connect(a)]);
    const kutsu = async (name: string, args: Record<string, unknown> = {}) => {
      const [osa] = (await client.callTool({ name, arguments: args })).content as {
        text: string;
      }[];
      return { teksti: osa?.text ?? '', tulos: JSON.parse(osa?.text ?? 'null') };
    };
    return { client, kutsu };
  }

  it('yksikään lukutyökalu ei paljasta nimiä, eikä tositetyökalu palkan summaa', async () => {
    const { client, kutsu } = await kutsuja({ vainLuku: true });
    const { tools } = await client.listTools();
    const syotteet: Record<string, Record<string, unknown>[]> = {
      tosite: Object.values(id).map((i) => ({ id: i })),
      liitteet: Object.values(id).map((i) => ({ tosite: i })),
      raportti: [{ muoto: 'tulos/yleinen', pvm: '2026-12-31' }],
      tositteet_haku: [{}, { bucket: 'luonnos' }],
      puuttuvat_kuitit: [{ alkaen: '2026-01-01', loppuen: '2026-12-31' }],
    };
    for (const { name } of tools) {
      for (const args of syotteet[name] ?? [{}]) {
        const { teksti, tulos } = await kutsu(name, args);
        expect(tulos.koodi, `${name}: ${teksti}`).toBeUndefined();
        expect(teksti, name).not.toMatch(/meik[äa]l|juhani|virtanen|010190/i);
        // saldot ja raportit ovat summia koko kirjasta
        if (!['saldot', 'raportti'].includes(name)) expect(teksti, name).not.toMatch(/34567[89]/);
      }
    }
  });

  it('palkkatositteesta jää päivä, numero ja tilit, ja tulos kertoo piilotuksesta', async () => {
    const { kutsu } = await kutsuja();
    for (const avain of ['palkka', 'kasinPalkka']) {
      const { tulos } = await kutsu('tosite', { id: id[avain] });
      expect(tulos).toMatchObject({ pvm: PVM, otsikko: '[palkkatiedot piilotettu]' });
      expect(tulos.viennit).toMatchObject([
        { tili: 5000, debet: null, kredit: null, selite: '[palkkatiedot piilotettu]' },
        { tili: 1930, debet: null, kredit: null },
      ]);
      expect(tulos.piilotettu).toContain('--palkat');
    }
    const haku = (await kutsu('tositteet_haku')).tulos;
    const rivi = haku.tositteet.find((t: { id: number }) => t.id === id.palkka);
    expect(rivi.debetSumma).toBeNull();
    // Haku ei löydä palkkatositetta sen oikealla otsikolla.
    expect((await kutsu('tositteet_haku', { teksti: 'helmikuu' })).tulos.lukumaara).toBe(0);
  });

  it('maksu työntekijälle on piilossa tilistä riippumatta: otsikko, viite tai liite riittää', async () => {
    const maksu = (tieto: { otsikko: string; viite?: string }) =>
      kirjassa((c) =>
        c.luoTosite({
          pvm: PVM,
          tyyppi: TositeTyyppi.MENO,
          tila: 50,
          sarja: '',
          viennit: [vienti(4010, 98765), vienti(1930, -98765)],
          ...tieto,
        }),
      );
    const viitteella = await maksu({ otsikko: 'Maksu', viite: 'Helmikuun palkka' });
    const liitteella = await maksu({ otsikko: 'Maksu' });
    await kirjassa((c) =>
      c.lisaaLiite({
        tosite: liitteella.id,
        nimi: 'tilinauha-02.pdf',
        tyyppi: 'application/pdf',
        luotu: '2026-02-10T00:00:00.000Z',
        data: new Uint8Array([1]),
      }),
    );
    const { kutsu } = await kutsuja();
    for (const tosite of [id.kulut, viitteella.id, liitteella.id]) {
      expect((await kutsu('tosite', { id: tosite })).tulos.otsikko).toBe(
        '[palkkatiedot piilotettu]',
      );
      const { tulos } = await kutsu('luonnos_muokkaus', { id: tosite, pvm: PVM });
      expect(tulos.koodi).toBe('YKSITYISYYS');
    }
    for (const [nimi, syote] of [
      ['tositteet_haku', { bucket: 'luonnos' }],
      ['puuttuvat_kuitit', { alkaen: PVM, loppuen: PVM }],
      ['viennit_haku', { tili: 1930 }],
    ] as const)
      expect((await kutsu(nimi, syote)).teksti, nimi).not.toMatch(/98765|987,65/);
  });

  it('muut tositteet näkyvät summineen, eikä turhaa huomautusta tule', async () => {
    const { kutsu } = await kutsuja();
    const yritys = (await kutsu('tosite', { id: id.yritys })).tulos;
    expect(yritys).toMatchObject({ otsikko: 'Lasku Asiakas Oy', kumppani: { nimi: 'Asiakas Oy' } });
    expect(yritys.piilotettu).toBeUndefined();
  });

  it('tiliotteen palkkarivi peitetään, muut rivit näkyvät', async () => {
    const { kutsu } = await kutsuja();
    const { teksti, tulos } = await kutsu('tiliote', { polku: 'helmikuu.pdf' });
    expect(tulos.rivit[0]).toMatchObject({ nimi: '[palkkatiedot piilotettu]', maara: null });
    expect(tulos.rivit[1]).toMatchObject({ nimi: 'PILVIPALVELU', maara: { sentit: -2000 } });
    expect(teksti).not.toMatch(/meikäl/i);
  });

  it.each([
    'MEIKÄLÄINEN',
    'M. Meikäläinen',
    'M.MEIKALAINEN',
    'Meikäläinen M',
    'meikäläinen matti j',
  ])('lähtevä rivi peitetään myös nimellä %s', async (saaja) => {
    writeFileSync(
      join(kansio, 'muoto.pdf'),
      luoTestiPdf(TILIOTE.map((r) => r.replace('MEIKÄLÄINEN MATTI', saaja))),
    );
    // Ilman kirjattua palkkaa rivin tunnistaa vain nimestä.
    await kirjassa(async (c) => {
      await c.poistaTosite(id.palkka as number);
      await c.poistaTosite(id.kasinPalkka as number);
    });
    const { kutsu } = await kutsuja();
    const { teksti, tulos } = await kutsu('tiliote', { polku: 'muoto.pdf' });
    expect(tulos.rivit[0]).toMatchObject({ nimi: '[palkkatiedot piilotettu]', maara: null });
    expect(tulos.rivit[1]).toMatchObject({ nimi: 'PILVIPALVELU', maara: { sentit: -2000 } });
    expect(teksti).not.toMatch(/meik[äa]l/i);
  });

  it('myyjäsäännön palkkatili peittää rivin, vaikka nimi ei kerro palkasta', async () => {
    await kirjassa((c) =>
      c.paivitaAsetukset({
        TasmaysMenotiliSaannot: JSON.stringify([{ hae: 'pilvipalvelu', tili: 5000 }]),
      }),
    );
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'helmikuu.pdf' });
    expect(tulos.rivit[1]).toMatchObject({
      nimi: '[palkkatiedot piilotettu]',
      maara: null,
      kirjaus: { tili: 5000, tilinLahde: 'saanto' },
    });
  });

  it('sukunimi osuu vain kokonaisena sanana ja vain lähtevään riviin', async () => {
    const rivit = [
      ...TILIOTE.slice(0, 5),
      '10.02 10.02 MEIKÄLÄISENKATU KIOSKI -10,00 4.990,00',
      '11.02 11.02 MEIKÄLÄINEN 30,00 5.020,00',
      '28.02.2026 Saldo 5.020,00',
    ];
    writeFileSync(join(kansio, 'muut.pdf'), luoTestiPdf(rivit));
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'muut.pdf' });
    expect(tulos.rivit.map((r: { maara: { sentit: number } }) => r.maara.sentit)).toEqual([
      -1000, 3000,
    ]);
    // Ilman palkkariviä saldot näkyvät.
    expect(tulos.saldot).toMatchObject({ loppusaldo: { sentit: 502000 }, tasmaa: true });
  });

  it('palkkarivin kanssa saldoista kerrotaan vain täsmäys, ei lukuja eikä erotusta', async () => {
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'helmikuu.pdf' });
    expect(tulos.saldot).toEqual({ tasmaa: true });
    expect(tulos.kirjanpito).toEqual({ tasmaa: false });
    const { tulos: kaikki } = await (await kutsuja({ palkat: true })).kutsu('tiliote', {
      polku: 'helmikuu.pdf',
    });
    expect(kaikki.saldot.tapahtumienSumma.sentit).toBe(-PALKKA - 2000);
    expect(kaikki.kirjanpito.erotus.sentit).toBe(500000);
  });

  it('kansion palkkalaskelma ei näy ylijääneissä kuiteissa', async () => {
    mkdirSync(join(kansio, 'kuitit'));
    writeFileSync(
      join(kansio, 'kuitit', 'palkkalaskelma-meikalainen.pdf'),
      luoTestiPdf(['Testi Oy', 'Päivämäärä 10.02.2026', 'Yhteensä 3999,99 EUR']),
    );
    const { kutsu } = await kutsuja();
    const { teksti } = await kutsu('tiliote', { polku: 'helmikuu.pdf', kuittikansio: 'kuitit' });
    expect(teksti).not.toMatch(/meik[äa]l|399999/i);
  });

  it.each([
    ['nimi', 'TILINAUHA 2/2026'],
    ['nimi', 'LOMARAHAT'],
    ['nimi', 'PALKAT 02/26'],
  ])('rivin %s kertoo palkasta: %s', async (_kentta, saaja) => {
    writeFileSync(
      join(kansio, 'sana.pdf'),
      luoTestiPdf(TILIOTE.map((r) => r.replace('PILVIPALVELU', saaja))),
    );
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'sana.pdf' });
    expect(tulos.rivit[1]).toMatchObject({ nimi: '[palkkatiedot piilotettu]', maara: null });
  });

  it('riville täsmäävä tilinauha peittää rivin, muu kuitti ei', async () => {
    mkdirSync(join(kansio, 'kuitit'));
    const kuitti = luoTestiPdf(['Pilvipalvelu', 'Päivämäärä 15.02.2026', 'Yhteensä 20,00 EUR']);
    writeFileSync(join(kansio, 'kuitit', 'tilinauha-02.pdf'), kuitti);
    const { kutsu } = await kutsuja();
    const syote = { polku: 'helmikuu.pdf', kuittikansio: 'kuitit' };
    const { teksti, tulos } = await kutsu('tiliote', syote);
    expect(tulos.rivit[1]).toMatchObject({ maara: null, kuitti: { tasmays: 'summa' } });
    expect(teksti).not.toContain('tilinauha');
    renameSync(join(kansio, 'kuitit', 'tilinauha-02.pdf'), join(kansio, 'kuitit', 'pilvi.pdf'));
    expect((await kutsu('tiliote', syote)).tulos.rivit[1]).toMatchObject({
      nimi: 'PILVIPALVELU',
      kuitti: { nimi: 'pilvi.pdf' },
    });
  });

  it('peitetystä rivistä tehdyn luonnoksen nimi ja summa eivät näy myöhemmin', async () => {
    writeFileSync(
      join(kansio, 'rivi.pdf'),
      luoTestiPdf(TILIOTE.map((r) => r.replace('MEIKÄLÄINEN MATTI', 'M. MEIKÄLÄINEN'))),
    );
    await kirjassa(async (c) => {
      await c.poistaTosite(id.palkka as number);
      await c.poistaTosite(id.kasinPalkka as number);
    });
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'rivi.pdf', luonnokset: true });
    const luonnos = tulos.rivit[0].luonnos;
    expect((await kirjassa((c) => c.haeTosite(luonnos)))?.otsikko).toMatch(/Meikäläinen/);
    for (const [nimi, syote] of [
      ['tosite', { id: luonnos }],
      ['tositteet_haku', { bucket: 'luonnos' }],
      ['puuttuvat_kuitit', { alkaen: PVM, loppuen: PVM }],
      ['viennit_haku', { tili: 1930 }],
      ['luonnos_muokkaus', { id: luonnos }],
    ] as const)
      expect((await kutsu(nimi, syote)).teksti, nimi).not.toMatch(/meikäl|345678|3[ .]?456,78/i);
  });

  it('ohje kertoo, että palkkojen yhteissummat näkyvät', async () => {
    const { client, kutsu } = await kutsuja();
    expect(client.getInstructions()).toContain('yhteissummat näkyvät');
    expect((await kutsu('tosite', { id: id.palkka })).tulos.piilotettu).toContain(
      'yhteissummat näkyvät',
    );
    const { saldot } = (await kutsu('saldot', { tilit: [5000], pvm: '2026-12-31' })).tulos;
    expect(Math.abs(saldot[0].sentit)).toBe(PALKKA);
  });

  it('peitetty teksti ei päädy kirjaan, eikä palkkaluonnosta voi muuttaa', async () => {
    const { kutsu } = await kutsuja();
    const merkki = await kutsu('luonnos_muokkaus', {
      id: id.kulut,
      otsikko: '[palkkatiedot piilotettu]',
    });
    expect(merkki.tulos.koodi).toBe('YKSITYISYYS');
    for (const nimi of ['luonnos_muokkaus', 'luonnos_poisto']) {
      const { tulos } = await kutsu(nimi, { id: id.kasinPalkka, pvm: PVM });
      expect(tulos.koodi).toBe('YKSITYISYYS');
    }
  });

  it('palkkaluonnokseen liitetty kuitti ei muuta vientejä eikä paljasta, täsmääkö summa', async () => {
    const { kutsu } = await kutsuja();
    const euroina = (snt: number) =>
      `${Math.floor(snt / 100)},${String(snt % 100).padStart(2, '0')}`;
    const liita = async (nimi: string, summa: string) => {
      writeFileSync(
        join(kansio, nimi),
        luoTestiPdf(['Kauppa Oy', 'Päiväys 10.02.2026', 'Alv 25,5 %', `Yhteensä ${summa} EUR`]),
      );
      const { tulos } = await kutsu('liite_lisays', { tosite: id.kasinPalkka, polku: nimi });
      expect(tulos.id).toBeGreaterThan(0);
      return { alvTaytetty: tulos.alvTaytetty, huomautus: tulos.huomautus };
    };
    const tyhja = { alvTaytetty: [], huomautus: null };
    expect(await liita('vaara.pdf', '1,00')).toEqual(tyhja);
    expect(await liita('oikea.pdf', euroina(PALKKA + 1))).toEqual(tyhja);
    const nyt = await kirjassa((c) => c.haeTosite(id.kasinPalkka as number));
    expect(nyt?.viennit.map((v) => v.alvKoodi)).toEqual([0, 0]);
  });

  it.each(['Kululasku Matti Meikäläiselle', 'Meikäläisen Matin matkat', 'MEIKALAISELTA MATTI'])(
    'taivutettu nimi piilotetaan: %s',
    async (otsikko) => {
      await kirjassa((c) =>
        c.luoTosite({
          pvm: PVM,
          tyyppi: TositeTyyppi.MENO,
          sarja: '',
          otsikko,
          tila: 100,
          viennit: [vienti(4010, 77777), vienti(1930, -77777)],
        }),
      );
      const { kutsu } = await kutsuja();
      for (const nimi of ['tositteet_haku', 'puuttuvat_kuitit']) {
        const { teksti } = await kutsu(nimi, {});
        expect(teksti).not.toMatch(/meik[äa]l[äa]i/i);
      }
    },
  );

  it('sukunimeä muistuttava yritys ei ole työntekijä', async () => {
    await kirjassa(async (c) => {
      await c.paivitaAsetukset({
        PalkatTyontekijat: JSON.stringify([{ id: 'a', nimi: 'Anna Salo', hetu: '010190-999X' }]),
      });
    });
    writeFileSync(
      join(kansio, 'salo.pdf'),
      luoTestiPdf([
        ...TILIOTE.slice(0, 5),
        '10.02 10.02 SALON AUTOHUOLTO -10,00 4.990,00',
        '28.02.2026 Saldo 4.990,00',
      ]),
    );
    const { kutsu } = await kutsuja();
    const { tulos } = await kutsu('tiliote', { polku: 'salo.pdf' });
    expect(tulos.rivit[0].nimi).toMatch(/salon autohuolto/i);
  });

  it('komentorivi piilottaa samat tiedot, ja --palkat näyttää ne', async () => {
    const aja = async (...argv: string[]) => {
      const { out, err, io: streams } = io();
      const koodi = await suorita([...argv, '--kirja', kirja], streams);
      return { koodi, teksti: out.join('') + err.join('') };
    };
    const tosite = String(id.palkka);
    for (const muoto of [[], ['--json']]) {
      const piilossa = await aja('tosite', tosite, ...muoto);
      expect(piilossa.koodi).toBe(0);
      expect(piilossa.teksti).toContain('[palkkatiedot piilotettu]');
      expect(piilossa.teksti).toContain('--palkat');
      expect(piilossa.teksti).not.toMatch(/Meikäläinen|3.?456|345678/i);
      const kaikki = await aja('tosite', tosite, '--palkat', ...muoto);
      expect(kaikki.teksti).toContain('Matti Juhani Meikäläinen');
      expect(kaikki.teksti).not.toContain('piilotettu');
    }
    // Tekstituloste kestää myös rivit, joiden summa on piilossa.
    const tiliote = await aja('tiliote', join(kansio, 'helmikuu.pdf'));
    expect(tiliote).toMatchObject({ koodi: 0 });
    expect(tiliote.teksti).toContain('[palkkatiedot piilotettu]');
    expect(tiliote.teksti).toContain('PILVIPALVELU');
    expect(tiliote.teksti).not.toMatch(/Meikäläinen|3.?456|1.?543/i);
    writeFileSync(
      join(kansio, 'kuititon.pdf'),
      luoTestiPdf([
        ...TILIOTE.slice(0, 5),
        '11.02 11.02 MEIKÄLÄINEN MATTI -3.000,00 2.000,00',
        '28.02.2026 Saldo 2.000,00',
      ]),
    );
    const kuititon = await aja('tiliote', join(kansio, 'kuititon.pdf'));
    expect(kuititon).toMatchObject({ koodi: 0 });
    expect(kuititon.teksti).toContain('kuitti puuttuu: rivi 1 [palkkatiedot piilotettu]');
    expect(kuititon.teksti).not.toMatch(/Meikäläinen|3.?000|2.?000/i);
    for (const komento of ['tositteet', 'viennit', 'puuttuvat-kuitit', 'saldot', 'alv'])
      expect((await aja(komento)).koodi, komento).toBe(0);
    expect((await aja('tositteet', '--bucket', 'luonnos')).koodi).toBe(0);
    expect((await aja('liitteet', tosite)).teksti).not.toContain('meikalainen');
    // Palkkaluonnosta ei voi poistaa näkemättä sitä.
    const poisto = await aja('poista-luonnos', String(id.kasinPalkka));
    expect(poisto.koodi).toBe(1);
    expect(poisto.teksti).toContain('YKSITYISYYS');
  });

  it('--palkat näyttää kaiken', async () => {
    const { client, kutsu } = await kutsuja({ palkat: true });
    const { tulos } = await kutsu('tosite', { id: id.palkka });
    expect(tulos.otsikko).toBe('Palkat helmikuu');
    expect(tulos.viennit[0]).toMatchObject({ debet: { sentit: PALKKA } });
    expect(tulos.piilotettu).toBeUndefined();
    expect(client.getInstructions()).not.toContain('piilotettu');
  });

  it('lukukelvoton työntekijärekisteri pysäyttää eikä vuoda', async () => {
    await kirjassa((c) => c.paivitaAsetukset({ PalkatTyontekijat: '{rikki' }));
    const { kutsu } = await kutsuja();
    expect((await kutsu('tosite', { id: id.kulut })).tulos.koodi).toBe('YKSITYISYYS');
  });
});
