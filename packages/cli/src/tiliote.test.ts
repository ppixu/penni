import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { luoTestiPdf } from '@penni/luku/testi';
import { luoEml } from '@penni/sahkoposti/testi';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { suorita } from './suorita.js';
import { io } from './testi/io.js';
import { luoTestikirja, siemennaTositteet } from './testi/kirja.js';

const hakemisto = mkdtempSync(join(tmpdir(), 'penni-cli-tiliote-'));

/** Kuvitteellinen kuukausitiliote helmikuulta; kirjassa myynti 100,00 € on kirjattu 1.2. */
function tiliotePdf(nimi: string, rivit: readonly string[]): string {
  const polku = join(hakemisto, nimi);
  writeFileSync(polku, luoTestiPdf(rivit));
  return polku;
}
const HELMIKUU = [
  'Tiliote',
  'TESTI OY',
  'Kausi: 01.02.2026 - 28.02.2026',
  'Kirjauspäivä Arvopäivä Saaja/Maksaja Määrä Saldo',
  '31.01.2026 Saldo 0,00',
  '02.02 02.02 ASIAKAS OY 100,00 100,00',
  'Viite 1232',
  '16.02 16.02 PILVIPALVELU -20,00 80,00',
  'Korttiosto',
  '28.02.2026 Saldo 80,00',
];

describe('tiliote', () => {
  let kirja: string;
  let pdf: string;

  beforeEach(async () => {
    kirja = luoTestikirja();
    await siemennaTositteet(kirja);
    pdf = tiliotePdf('helmikuu.pdf', HELMIKUU);
  });

  it('reads the PDF and reports period, balance checks and per-row booking state', async () => {
    const { out, io: streams } = io();
    const koodi = await suorita(['--kirja', kirja, 'tiliote', pdf, '--json'], streams);
    expect(koodi).toBe(0);
    const tulos = JSON.parse(out.join(''));
    expect(tulos.pankkitili).toEqual({ numero: 1930, nimi: 'Pankkitili' });
    expect(tulos.muoto).toBe('kuukausitiliote');
    expect(tulos.kausi).toEqual({ alkaa: '2026-02-01', loppuu: '2026-02-28' });
    expect(tulos.saldot).toMatchObject({
      alkusaldo: { sentit: 0 },
      loppusaldo: { sentit: 8000 },
      tapahtumienSumma: { sentit: 8000 },
      tasmaa: true,
    });
    expect(tulos.kirjanpito).toMatchObject({
      pvm: '2026-01-31',
      saldo: { sentit: 0 },
      tasmaa: true,
    });
    expect(tulos.rivit).toHaveLength(2);
    expect(tulos.rivit[0]).toMatchObject({
      nimi: 'ASIAKAS OY',
      viite: '1232',
      maara: { sentit: 10000 },
      tila: 'joKirjattu',
      kirjattu: true,
    });
    expect(tulos.rivit[1]).toMatchObject({ nimi: 'PILVIPALVELU', kirjattu: false, luonnos: null });
    expect(tulos.luonnokset).toBeNull();
  });

  it('--luonnokset creates drafts for unbooked rows and tags them with --agentti', async () => {
    const { out, io: streams } = io();
    const koodi = await suorita(
      ['--kirja', kirja, '--agentti', 'claude-code', 'tiliote', pdf, '--luonnokset', '--json'],
      streams,
    );
    expect(koodi).toBe(0);
    const tulos = JSON.parse(out.join(''));
    expect(tulos.luonnokset).toHaveLength(1);
    const id = tulos.rivit[1].luonnos;
    expect(tulos.luonnokset).toEqual([id]);

    const tosite = io();
    await suorita(['--kirja', kirja, 'tosite', String(id), '--json'], tosite.io);
    const luonnos = JSON.parse(tosite.out.join(''));
    expect(luonnos).toMatchObject({ tila: 50, tunniste: 0, pvm: '2026-02-16' });
    expect(luonnos.viennit).toContainEqual(
      expect.objectContaining({ tili: 1930, kredit: expect.objectContaining({ sentit: 2000 }) }),
    );
    const storage = createSqliteStorage({}, { tiedosto: kirja });
    try {
      expect((await storage.getLoki(id)).at(-1)?.lahde).toBe('claude-code');
    } finally {
      storage.close();
    }
  });

  it('--kuitit takes the PDFs out of saved emails and attaches the right one', async () => {
    const kuitit = mkdtempSync(join(hakemisto, 'eml-'));
    const viesti = (rivit: string[]) =>
      luoEml({
        liitteet: [{ nimi: 'invoice.pdf', tyyppi: 'application/pdf', data: luoTestiPdf(rivit) }],
      });
    // two senders, same attachment name; only the second one matches the statement row
    writeFileSync(
      join(kuitit, '1.eml'),
      viesti(['Kuvapankki Lumo Oy', 'Päivämäärä 3.02.2026', 'Yhteensä 77,00 EUR']),
    );
    const oikea = ['Pilvipalvelu Oy', 'Päivämäärä 15.02.2026', 'Yhteensä 20,00 EUR'];
    writeFileSync(join(kuitit, '2.eml'), viesti(oikea));
    writeFileSync(join(kuitit, '3.eml'), luoEml({ html: '<p>Kiitos</p>' }));
    writeFileSync(join(kuitit, '4.eml'), viesti(HELMIKUU)); // a statement is not a receipt

    const { out, io: streams } = io();
    const koodi = await suorita(
      ['--kirja', kirja, 'tiliote', pdf, '--json', '--luonnokset', '--kuitit', kuitit],
      streams,
    );
    expect(koodi).toBe(0);
    const tulos = JSON.parse(out.join(''));
    expect(tulos.rivit[1]).toMatchObject({
      kuitti: { nimi: 'invoice (2).pdf', tasmays: 'summa' },
      kuittiLiitetty: true,
    });
    expect(tulos.kuititIlmanTapahtumaa).toMatchObject([
      { nimi: 'invoice.pdf', syy: 'eiTapahtumaa' },
      { nimi: '3.eml', syy: 'Viestissä ei ole PDF- tai kuvaliitettä. Tulosta viesti PDF:ksi.' },
    ]);
    const lista = io();
    await suorita(
      ['--kirja', kirja, 'liitteet', String(tulos.rivit[1].luonnos), '--json'],
      lista.io,
    );
    expect(JSON.parse(lista.out.join('')).liitteet).toMatchObject([
      { nimi: 'invoice (2).pdf', tyyppi: 'application/pdf', koko: luoTestiPdf(oikea).length },
    ]);
  });

  it('--rivit picks and corrects rows, --kuitit attaches receipts, --tallenna-tiliote stores the file', async () => {
    const kuitit = mkdtempSync(join(hakemisto, 'kuitit-'));
    writeFileSync(
      join(kuitit, 'pilvi.pdf'),
      luoTestiPdf(['Pilvipalvelu Oy', 'Päivämäärä 15.02.2026', 'Yhteensä 20,00 EUR']),
    );
    const { out, io: streams } = io();
    const koodi = await suorita(
      [
        ...['--kirja', kirja, 'tiliote', pdf, '--json', '--luonnokset', '--tallenna-tiliote'],
        ...['--kuitit', kuitit, '--rivit', '[{"nro":2,"tili":7300,"otsikko":"Pilvi"}]'],
      ],
      streams,
    );
    expect(koodi).toBe(0);
    const tulos = JSON.parse(out.join(''));
    expect(tulos.rivit[1]).toMatchObject({ kuittiLiitetty: true, virhe: null });
    expect(tulos.tilioteTosite.uusi).toBe(true);

    const tosite = io();
    await suorita(
      ['--kirja', kirja, 'tosite', String(tulos.rivit[1].luonnos), '--json'],
      tosite.io,
    );
    const luonnos = JSON.parse(tosite.out.join(''));
    expect(luonnos.otsikko).toBe('Pilvi');
    expect(luonnos.viennit.map((v: { tili: number }) => v.tili)).toEqual([7300, 1930]);
    expect(luonnos.liitteet[0].nimi).toBe('pilvi.pdf');

    const vaara = io();
    expect(
      await suorita(['--kirja', kirja, 'tiliote', pdf, '--rivit', 'kaikki', '--json'], vaara.io),
    ).toBe(1);
    expect(JSON.parse(vaara.err.join('')).koodi).toBe('SYOTE');
  });

  it('--tili overrides the bank account; text mode prints the rows as a table', async () => {
    const { out, io: streams } = io();
    const koodi = await suorita(['--kirja', kirja, 'tiliote', pdf, '--tili', '1935'], streams);
    expect(koodi).toBe(0);
    const teksti = out.join('');
    expect(teksti).toMatch(/^nro\s+pvm\s+nimi/m);
    expect(teksti).toContain('PILVIPALVELU');
    expect(teksti).toContain('pankkitili: numero=1935, nimi=Toinen pankkitili');
    expect(teksti).toContain('tasmaa=true');
    expect(teksti).not.toContain('{"sentit');
    // ei ehdotusta: oletustili näkyy, ja rivit luetellaan numeron, nimen ja summan kanssa
    expect(teksti).toMatch(/PILVIPALVELU .*4010 Aine- ja tavaraostot 25,5 % \(OLETUS\) +ei alv:tä/);
    expect(teksti).toMatch(/^kuitti puuttuu: .*rivi 2 PILVIPALVELU .20,00\s€$/m);
    expect(teksti).toMatch(/^tili puuttuu: .*rivi 2 PILVIPALVELU/m);
    expect(teksti).toContain('ei luotu, tämä on esikatselu');
  });

  it('text mode tells drafts from booked vouchers on a second run', async () => {
    const aja = async (...lisa: string[]) => {
      const { out, io: streams } = io();
      expect(await suorita(['--kirja', kirja, 'tiliote', pdf, ...lisa], streams)).toBe(0);
      return out.join('');
    };
    expect(await aja('--luonnokset')).toMatch(
      /^luonnokset: 1 uutta, tositteiden id:t 3 \(eivät vielä kirjanpidossa\)$/m,
    );
    const toinen = await aja('--luonnokset');
    expect(toinen).toContain('rivien tilat: jo kirjattu 1 kpl, luonnos olemassa 1 kpl');
    expect(toinen).toMatch(/PILVIPALVELU .*luonnos olemassa +3$/m);
    expect(toinen).toMatch(/ASIAKAS OY .*jo kirjattu +2026-1 +1$/m);
    expect(toinen).toContain('luonnokset: ei uusia');
  });

  it('text mode explains an opening balance the book does not have', async () => {
    const ero = tiliotePdf(
      'ero.pdf',
      HELMIKUU.map((r) =>
        r.replace(/(Saldo |100,00 |-20,00 )(\S+)$/, (_m, alku: string, saldo: string) =>
          alku === 'Saldo ' || /^\d/.test(saldo) ? `${alku}1.${saldo.padStart(6, '0')}` : _m,
        ),
      ),
    );
    const { out, io: streams } = io();
    expect(await suorita(['--kirja', kirja, 'tiliote', ero], streams)).toBe(0);
    expect(out.join('')).toMatch(
      /^kirjanpito: Tiliotteen mukaan tilillä oli 31\.1\.2026 1\s000,00\s€, mutta kirjanpidossa 0,00\s€: .*tilinavaus/m,
    );
  });

  it('reports a PDF without the expected content and a missing file', async () => {
    const vaara = tiliotePdf('muistio.pdf', ['Muistio', 'Tässä ei ole yhtään tilitapahtumaa.']);
    const vaaraMuoto = io();
    expect(await suorita(['--kirja', kirja, 'tiliote', vaara, '--json'], vaaraMuoto.io)).toBe(1);
    expect(JSON.parse(vaaraMuoto.err.join('')).koodi).toBe('VAARA_MUOTO');

    const puuttuu = io();
    expect(
      await suorita(
        ['--kirja', kirja, 'tiliote', join(hakemisto, 'eiole.pdf'), '--json'],
        puuttuu.io,
      ),
    ).toBe(1);
    expect(JSON.parse(puuttuu.err.join('')).koodi).toBe('TIEDOSTO');
  });

  /** Kopioi moottorin synteettisen tiedostofikstuurin testihakemistoon. */
  function fikstuuri(nimi: string, kohde: string): string {
    const polku = join(hakemisto, kohde);
    copyFileSync(
      fileURLToPath(new URL(`../../engine/src/tiliote/tiedosto/fixtures/${nimi}`, import.meta.url)),
      polku,
    );
    return polku;
  }

  it('reads a camt.053 file just like a PDF', async () => {
    const camt = fikstuuri('camt053-perus.xml', 'tiliote.xml');
    const { out, io: streams } = io();
    const koodi = await suorita(['--kirja', kirja, 'tiliote', camt, '--json'], streams);
    expect(koodi).toBe(0);
    const tulos = JSON.parse(out.join(''));
    expect(tulos.rivit.length).toBeGreaterThan(0);
  });

  it('reads a CSV from a recognised bank', async () => {
    const csv = fikstuuri('csv-nordea.csv', 'nordea.csv');
    const { io: streams } = io();
    expect(await suorita(['--kirja', kirja, 'tiliote', csv, '--json'], streams)).toBe(0);
  });

  it('explains that the CLI needs a recognised bank CSV for an unknown layout', async () => {
    const csv = fikstuuri('csv-tuntematon.csv', 'tuntematon.csv');
    const { err, io: streams } = io();
    expect(await suorita(['--kirja', kirja, 'tiliote', csv, '--json'], streams)).toBe(1);
    const virhe = JSON.parse(err.join(''));
    expect(virhe.koodi).toBe('CSV_SARAKKEET');
    expect(virhe.viesti ?? virhe.message ?? err.join('')).toContain('Komentorivi tarvitsee');
  });

  it('rejects a file that is not a statement (JPEG bytes) with the supported formats', async () => {
    const kuva = join(hakemisto, 'kuva.jpg');
    writeFileSync(kuva, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]));
    const { err, io: streams } = io();
    expect(await suorita(['--kirja', kirja, 'tiliote', kuva, '--json'], streams)).toBe(1);
    expect(JSON.parse(err.join('')).koodi).toBe('VAARA_MUOTO');
    const viesti: string = JSON.parse(err.join('')).virhe;
    expect(viesti).toContain('Tuettuja muotoja ovat PDF-tiliote');
    // The supported formats are listed exactly once.
    expect(viesti.match(/camt\.053/g)).toHaveLength(1);
  });
});
