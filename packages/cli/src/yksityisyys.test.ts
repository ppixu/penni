import { mkdtempSync, writeFileSync } from 'node:fs';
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

  it('muut tositteet näkyvät summineen, eikä turhaa huomautusta tule', async () => {
    const { kutsu } = await kutsuja();
    const kulut = (await kutsu('tosite', { id: id.kulut })).tulos;
    expect(kulut.otsikko).toBe('Kulukorvaus [nimi piilotettu]');
    expect(kulut.viennit[0]).toMatchObject({
      selite: '[nimi piilotettu]',
      debet: { sentit: 4200 },
    });
    const yritys = (await kutsu('tosite', { id: id.yritys })).tulos;
    expect(yritys).toMatchObject({ otsikko: 'Lasku Asiakas Oy', kumppani: { nimi: 'Asiakas Oy' } });
    expect(yritys.piilotettu).toBeUndefined();
    const puuttuvat = (await kutsu('puuttuvat_kuitit', { alkaen: PVM, loppuen: PVM })).tulos;
    const kulurivi = puuttuvat.tositteet.find((t: { id: number }) => t.id === id.kulut);
    expect(kulurivi.haku.sanat).toEqual(['Kulukorvaus']);
  });

  it('tiliotteen palkkarivi peitetään, muut rivit näkyvät', async () => {
    const { kutsu } = await kutsuja();
    const { teksti, tulos } = await kutsu('tiliote', { polku: 'helmikuu.pdf' });
    expect(tulos.rivit[0]).toMatchObject({ nimi: '[palkkatiedot piilotettu]', maara: null });
    expect(tulos.rivit[1]).toMatchObject({ nimi: 'PILVIPALVELU', maara: { sentit: -2000 } });
    expect(teksti).not.toMatch(/meikäl/i);
  });

  it('peitetty teksti ei päädy kirjaan, eikä palkkaluonnosta voi muuttaa', async () => {
    const { kutsu } = await kutsuja();
    const merkki = await kutsu('luonnos_muokkaus', {
      id: id.kulut,
      otsikko: 'Kulukorvaus [nimi piilotettu]',
    });
    expect(merkki.tulos.koodi).toBe('YKSITYISYYS');
    for (const nimi of ['luonnos_muokkaus', 'luonnos_poisto']) {
      const { tulos } = await kutsu(nimi, { id: id.kasinPalkka, pvm: PVM });
      expect(tulos.koodi).toBe('YKSITYISYYS');
    }
    // Muu muutos säilyttää oikean otsikon kirjassa.
    const { tulos } = await kutsu('luonnos_muokkaus', { id: id.kulut, pvm: '2026-02-11' });
    expect(tulos.otsikko).toBe('Kulukorvaus [nimi piilotettu]');
    const t = await kirjassa((c) => c.haeTosite(id.kulut as number));
    expect(t).toMatchObject({ pvm: '2026-02-11', otsikko: 'Kulukorvaus Matti Meikäläinen' });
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
