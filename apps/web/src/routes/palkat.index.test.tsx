import { kiinnitaTanaan } from '@/lib/tanaan';
import { tallennaPalkkaAjo } from '@/palkat/tallennaPalkkaAjo';
import { PALKAT_ASETUKSET, TYONTEKIJA_A, luonnosA, palkkaSiemen } from '@/test/palkkaFikstuuri';
import { renderRoute } from '@/test/renderRoute';
import type { KpClient } from '@penni/asiakas';
import { TositeTila, TositeTyyppi } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NYT = '2026-04-01T08:00:00.000Z';

/** Palkanmaksu 1.4.2026: netto 2 203,66 €, OmaVeroon 604,00 + 57,68 = 661,68 €. */
async function huhtikuunAjo(client: KpClient) {
  await tallennaPalkkaAjo(client, luonnosA('2026-04-01'), undefined, () => NYT);
}

const alkuperaiset = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

beforeEach(() => kiinnitaTanaan('2026-05-04'));
afterEach(() => {
  kiinnitaTanaan(null);
  Object.assign(URL, alkuperaiset);
  vi.restoreAllMocks();
});

/** Selaimen lataus: ladattujen tiedostojen nimet ja sisällöt. */
function seuraaLatauksia() {
  const nimet: string[] = [];
  const blobit: Blob[] = [];
  Object.assign(URL, {
    createObjectURL: vi.fn((b: Blob) => {
      blobit.push(b);
      return 'blob:palkka';
    }),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    nimet.push(this.download);
  });
  const teksti = (b: Blob) =>
    new Promise<string>((resolve, reject) => {
      const lukija = new FileReader();
      lukija.onload = () => resolve(String(lukija.result));
      lukija.onerror = () => reject(lukija.error);
      lukija.readAsText(b);
    });
  return { nimet, viimeisin: () => teksti(blobit.at(-1) as Blob) };
}

describe('/palkat', () => {
  it('listaa palkanmaksun määräpäivineen; lähettämätön ja myöhässä korostetaan', async () => {
    await renderRoute('/palkat', { seed: palkkaSiemen(), arrange: huhtikuunAjo });
    const lista = await screen.findByRole('table', { name: 'Palkanmaksut' });
    const rivi = within(lista).getByText('Testinen Aino').closest('tr') as HTMLElement;
    expect(rivi).toHaveTextContent('1.4.2026');
    expect(rivi).toHaveTextContent('2 203,66 €');
    // 1.4. + 5 pv = 6.4.2026 on 2. pääsiäispäivä → 7.4.
    const maarapaiva = within(rivi).getByText(/Määräpäivä 7\.4\.2026/);
    expect(maarapaiva).toHaveTextContent('Myöhässä');
    expect(within(rivi).getByRole('link', { name: 'Palkanmaksu 1.4.2026' })).toHaveAttribute(
      'href',
      '/palkat/1',
    );
    expect(screen.getByRole('link', { name: 'Uusi palkanmaksu' })).toHaveAttribute(
      'href',
      '/palkat/uusi',
    );
    expect(screen.getByRole('link', { name: 'Työntekijät' })).toHaveAttribute(
      'href',
      '/palkat/tyontekijat',
    );
    expect(screen.getByRole('link', { name: 'Palkka-asetukset' })).toHaveAttribute(
      'href',
      '/palkat/asetukset',
    );
  });

  it('määräpäivänä ilmoitus ei ole vielä myöhässä', async () => {
    kiinnitaTanaan('2026-04-07');
    await renderRoute('/palkat', { seed: palkkaSiemen(), arrange: huhtikuunAjo });
    expect(await screen.findByText(/Määräpäivä 7\.4\.2026/)).not.toHaveTextContent('Myöhässä');
  });

  it('OmaVero-yhteenveto: summat, eräpäivä, viite ja vakuutusvelat', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen({
        PalkatAsetukset: JSON.stringify({ ...PALKAT_ASETUKSET, omaVeroViite: '1234567890' }),
      }),
      arrange: huhtikuunAjo,
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    const rivi = (nimi: string) =>
      within(omaVero)
        .getByRole('button', { name: `Kopioi ${nimi}` })
        .closest('tr') as HTMLElement;
    expect(rivi('Ennakonpidätykset')).toHaveTextContent('604,00');
    expect(rivi('Työnantajan sairausvakuutusmaksu')).toHaveTextContent('57,68');
    expect(rivi('Yhteensä')).toHaveTextContent('661,68');
    expect(rivi('Eräpäivä')).toHaveTextContent('12.5.2026');
    expect(rivi('Viite')).toHaveTextContent('1234567890');
    expect(omaVero).toHaveTextContent('6.5.2026');
    const velat = screen.getByRole('region', { name: 'Vakuutusmaksuvelat' });
    expect(velat).toHaveTextContent('TyEL');
    expect(velat).toHaveTextContent('tili 2930');
    expect(velat).toHaveTextContent('tili 2935');
  });

  it('kopiointi vie summan leikepöydälle', async () => {
    const { user } = await renderRoute('/palkat', { seed: palkkaSiemen(), arrange: huhtikuunAjo });
    await user.click(await screen.findByRole('button', { name: 'Kopioi Yhteensä' }));
    expect(await navigator.clipboard.readText()).toBe('661,68');
    expect(await screen.findByText('Kopioitu: Yhteensä 661,68')).toBeInTheDocument();
  });

  it('Kirjaa maksetuksi: isompi maksu sulkee erän, loput ilman erää', async () => {
    const { user, client, storage } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: huhtikuunAjo,
    });
    await user.click(await screen.findByRole('button', { name: 'Kirjaa maksetuksi' }));
    const dialogi = screen.getByRole('dialog', { name: 'Kirjaa OmaVero-maksu 4/2026' });
    expect(dialogi).toHaveTextContent(/tiliotteelta/);
    expect(within(dialogi).getByLabelText('Maksupäivä')).toHaveValue('2026-05-04');
    expect(within(dialogi).getByLabelText('Maksutili')).toHaveValue('1910');
    const summa = within(dialogi).getByLabelText('Maksettu summa');
    expect(summa).toHaveValue('661,68');
    await user.clear(summa);
    await user.type(summa, '1000');
    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa maksu' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await storage.queryErat({})).get(1)).toBe(0);
    const maksu = await client.haeTosite(2);
    expect(maksu).toMatchObject({ tyyppi: TositeTyyppi.SIIRTO, tila: 100, pvm: '2026-05-04' });
    expect(maksu?.palkka).toBeUndefined();
    const verot = maksu?.viennit.filter((v) => v.tili === 2920) ?? [];
    expect(verot.map((v) => [v.era ?? null, v.debet]).sort()).toEqual(
      [
        [1, 60_400 + 5_768],
        [null, 100_000 - 66_168],
      ].sort(),
    );
    const omaVero = screen.getByRole('region', { name: 'OmaVero 4/2026' });
    expect(await within(omaVero).findByText('Maksettu')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kirjaa maksetuksi' })).not.toBeInTheDocument();
  });

  it('liian pieni summa ja jo muualla kirjattu maksu eivät synnytä tositetta', async () => {
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: huhtikuunAjo,
    });
    await user.click(await screen.findByRole('button', { name: 'Kirjaa maksetuksi' }));
    const dialogi = screen.getByRole('dialog');
    const summa = within(dialogi).getByLabelText('Maksettu summa');
    await user.clear(summa);
    await user.type(summa, '500');
    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa maksu' }));
    expect(await within(dialogi).findByRole('alert')).toHaveTextContent('pienempi');
    expect(await client.listaaTositteet({})).toHaveLength(1);

    // Palkka-ajo poistuu toisessa ikkunassa: vanhan näkymän avoin summa ei enää päde.
    await client.poistaTosite(1);
    await user.clear(summa);
    await user.type(summa, '661,68');
    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa maksu' }));
    await waitFor(() => expect(within(dialogi).getByRole('alert')).toHaveTextContent('muuttunut'));
    expect(await client.listaaTositteet({})).toHaveLength(0);
  });

  it('aiemman ajon muutoksen jälkeen luetellaan palkanmaksut, joiden pidätys on väärä', async () => {
    const kortit = TYONTEKIJA_A.verokortit.map((k) => ({ ...k, tuloraja: 400_000 as Cents }));
    await renderRoute('/palkat', {
      seed: palkkaSiemen({
        PalkatTyontekijat: JSON.stringify([{ ...TYONTEKIJA_A, verokortit: kortit }]),
      }),
      arrange: async (c) => {
        await huhtikuunAjo(c);
        await tallennaPalkkaAjo(c, luonnosA('2026-03-01'), undefined, () => NYT);
      },
    });
    const huomautus = await screen.findByRole('alert', { name: 'Ennakonpidätys on muuttunut' });
    expect(within(huomautus).getByRole('link', { name: 'Palkanmaksu 1.4.2026' })).toHaveAttribute(
      'href',
      '/palkat/1',
    );
    expect(huomautus).toHaveTextContent('Testinen Aino');
  });

  /** Huhtikuun ajo ja sen OmaVero-maksu kirjattuna tiliotteelta ilman erää. */
  const ajoJaTiliotemaksu = (client: KpClient) => ajoJaMaksu(client, 66_168);
  async function ajoJaMaksu(
    client: KpClient,
    summa: number,
    tila: number = TositeTila.KIRJANPIDOSSA,
  ) {
    await huhtikuunAjo(client);
    const v = (tili: number, debet: number, kredit: number) => ({
      tili,
      debet: debet as Cents,
      kredit: kredit as Cents,
      pvm: '2026-05-04',
      alvKoodi: 0,
      alvProsentti: 0,
    });
    await client.luoTosite({
      pvm: '2026-05-04',
      tyyppi: TositeTyyppi.MENO,
      tila,
      sarja: '',
      viennit: [v(2920, summa, 0), v(1910, 0, summa)],
    });
  }

  it('tiliotteelta kirjattu maksu: ei väitetä myöhästyneeksi, ja Maksu on jo kirjattu sulkee sen', async () => {
    kiinnitaTanaan('2026-06-01');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: ajoJaTiliotemaksu,
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    expect(omaVero).toHaveTextContent('Kirjanpidossa on jo maksu');
    expect(omaVero).not.toHaveTextContent('eräpäivä on mennyt');
    expect(within(omaVero).getByRole('link', { name: /^Tosite 1, 4\.5\.2026/ })).toHaveAttribute(
      'href',
      '/tositteet/2',
    );
    await user.click(within(omaVero).getByRole('button', { name: /^Maksu on jo kirjattu/ }));
    expect(await within(omaVero).findByText('Maksettu')).toBeInTheDocument();
    expect(omaVero).not.toHaveTextContent('Kirjanpidossa on jo maksu');
    expect(await client.listaaTositteet({})).toHaveLength(2);
  });

  it('Kirjaa maksetuksi pysähtyy jo kirjattuun maksuun; uuden voi silti kirjata', async () => {
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: ajoJaTiliotemaksu,
    });
    await user.click(await screen.findByRole('button', { name: 'Kirjaa maksetuksi' }));
    const dialogi = screen.getByRole('dialog');
    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa maksu' }));
    const viesti = await within(dialogi).findByRole('alert');
    expect(viesti).toHaveTextContent('Maksua ei kirjattu');
    expect(within(viesti).getByRole('link')).toHaveAttribute('href', '/tositteet/2');
    expect(await client.listaaTositteet({})).toHaveLength(2);

    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa silti uusi maksu' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await client.listaaTositteet({})).toHaveLength(3);
  });

  it('merkityn maksun voi perua kuukaudelta', async () => {
    const vahvistus = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: ajoJaTiliotemaksu,
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    await user.click(await within(omaVero).findByRole('button', { name: /^Maksu on jo kirjattu/ }));
    expect(await within(omaVero).findByText('Maksettu')).toBeInTheDocument();
    expect(vahvistus.mock.calls[0]?.[0]).toContain('Voit perua valinnan');
    expect(within(omaVero).getByRole('link', { name: /^Tosite 1, 4\.5\.2026/ })).toHaveAttribute(
      'href',
      '/tositteet/2',
    );
    await user.click(within(omaVero).getByRole('button', { name: /^Peru maksun merkintä/ }));
    expect(
      await within(omaVero).findByRole('button', { name: /^Maksu on jo kirjattu/ }),
    ).toBeInTheDocument();
    expect(omaVero).toHaveTextContent('Avoinna 661,68 €');
    expect((await client.haeTosite(2))?.viennit.some((v) => v.era != null)).toBe(false);
  });

  it('isompi veromaksu ei peitä mennyttä eräpäivää', async () => {
    kiinnitaTanaan('2026-06-01');
    await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: (c) => ajoJaMaksu(c, 200_000),
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    expect(omaVero).toHaveTextContent('Kirjanpidossa on jo maksu');
    expect(omaVero).toHaveTextContent('eräpäivä on mennyt');
  });

  it('luonnoksena oleva maksu pysäyttää kirjaamisen, mutta sitä ei voi merkitä', async () => {
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: (c) => ajoJaMaksu(c, 66_168, TositeTila.LUONNOS),
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    expect(
      await within(omaVero).findByRole('link', { name: /^Luonnos, 4\.5\.2026/ }),
    ).toHaveAttribute('href', '/tositteet/2');
    expect(omaVero).toHaveTextContent('Kirjaa luonnos ensin');
    expect(
      within(omaVero).queryByRole('button', { name: /^Maksu on jo kirjattu/ }),
    ).not.toBeInTheDocument();
    await user.click(within(omaVero).getByRole('button', { name: 'Kirjaa maksetuksi' }));
    const dialogi = screen.getByRole('dialog');
    await user.click(within(dialogi).getByRole('button', { name: 'Kirjaa maksu' }));
    const viesti = await within(dialogi).findByRole('alert');
    expect(viesti).toHaveTextContent('Maksua ei kirjattu');
    expect(within(viesti).getByRole('link', { name: /^Luonnos/ })).toBeInTheDocument();
    expect(await client.listaaTositteet({})).toHaveLength(1);
  });

  it('lataamatta tehty erillisilmoituksen merkintä näyttää tallennettavan summan', async () => {
    const vahvistus = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    await user.click(within(ilmoitus).getByRole('button', { name: 'Merkitse lähetetyksi' }));
    await waitFor(() => expect(vahvistus).toHaveBeenCalledTimes(1));
    expect(vahvistus.mock.calls[0]?.[0]).toMatch(/sairausvakuutusmaksu 57,68\s€/);
    expect(vahvistus.mock.calls[0]?.[0]).toContain('Et ole ladannut tiedostoa');
    expect((await client.haeAsetukset()).PalkatErillisilmoitukset).toBeUndefined();
  });

  it('kesken jäänyt tallennus ei näy maksettuna, vaan ohjaa tallentamaan uudelleen', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: async (c) => {
        const paivita = c.paivitaTosite.bind(c);
        c.paivitaTosite = async () => {
          throw new Error('yhteys katkesi');
        };
        await expect(huhtikuunAjo(c)).rejects.toThrow('tallennettiin');
        c.paivitaTosite = paivita;
      },
    });
    const omaVero = await screen.findByRole('region', { name: 'OmaVero 4/2026' });
    expect(within(omaVero).getByRole('alert')).toHaveTextContent('tallennus jäi kesken');
    expect(
      within(omaVero).getByRole('link', { name: 'Avaa ja tallenna uudelleen' }),
    ).toHaveAttribute('href', '/palkat/1/muokkaa');
    expect(omaVero).toHaveTextContent('Avoinna 661,68 €');
    expect(within(omaVero).queryByText('Maksettu')).not.toBeInTheDocument();
    expect(
      within(omaVero).queryByRole('button', { name: 'Kirjaa maksetuksi' }),
    ).not.toBeInTheDocument();
  });

  it('erillisilmoitus: lataus, merkintä lähetetyksi ja ohje samasta tunnisteesta', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const lataukset = seuraaLatauksia();
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen({ PalkatErillisilmoitukset: '{"2026-01":"2026-02-03"}' }),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    expect(ilmoitus).toHaveTextContent('Määräpäivä 5.5.2026');
    expect(ilmoitus).not.toHaveTextContent('Myöhässä');
    expect(ilmoitus).not.toHaveTextContent('kaksoiskappaleena');
    await user.click(within(ilmoitus).getByRole('button', { name: 'Lataa XML' }));
    await waitFor(() => expect(lataukset.nimet).toEqual(['erillisilmoitus-2026-04.xml']));
    const xml = await lataukset.viimeisin();
    expect(xml).toContain('<ReportId>ES-2026-04</ReportId>');
    expect(xml).toContain('<SummaryTransactionCode>102</SummaryTransactionCode>');
    expect(xml).toContain('<Amount>57.68</Amount>');

    await user.click(within(ilmoitus).getByRole('button', { name: 'Merkitse lähetetyksi' }));
    expect(await within(ilmoitus).findByText('Lähetetty 4.5.2026')).toBeInTheDocument();
    expect(ilmoitus).toHaveTextContent('kaksoiskappaleena');
    expect(ilmoitus).toHaveTextContent('Tulorekisterin asiointipalvelussa');
    expect(
      within(ilmoitus).queryByRole('button', { name: 'Merkitse lähetetyksi' }),
    ).not.toBeInTheDocument();
    expect(JSON.parse((await client.haeAsetukset()).PalkatErillisilmoitukset ?? '')).toEqual({
      '2026-01': '2026-02-03',
      '2026-04': { pvm: '2026-05-04', sava: 5768 },
    });
  });

  it('erillisilmoituksen lähetysmerkinnän voi perua; muut kuukaudet säilyvät', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen({
        PalkatErillisilmoitukset:
          '{"2026-01":"2026-02-03","2026-04":{"pvm":"2026-05-04","sava":5768}}',
      }),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    await user.click(within(ilmoitus).getByRole('button', { name: 'Peru lähetysmerkintä' }));
    expect(
      await within(ilmoitus).findByRole('button', { name: 'Merkitse lähetetyksi' }),
    ).toBeEnabled();
    expect((await client.haeAsetukset()).PalkatErillisilmoitukset).toBe('{"2026-01":"2026-02-03"}');
  });

  it('ajo poistettu ilmoituksen jälkeen: ei väitetä, ettei palkkoja maksettu', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen({
        PalkatErillisilmoitukset: '{"2026-03":{"pvm":"2026-04-02","sava":5768}}',
      }),
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 3/2026' });
    expect(ilmoitus).not.toHaveTextContent('ei maksettu palkkoja');
    expect(ilmoitus).toHaveTextContent('Ilmoituksessa: sairausvakuutusmaksu 57,68 €');
    expect(ilmoitus).toHaveTextContent('Kirjanpidossa nyt: ei palkanmaksua');
  });

  it('merkinnän jälkeen muuttuneesta palkanmaksusta varoitetaan', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen({ PalkatErillisilmoitukset: '{"2026-04":"2026-04-02"}' }),
      arrange: async (c) => {
        await tallennaPalkkaAjo(
          c,
          luonnosA('2026-04-01'),
          undefined,
          () => '2026-04-20T08:00:00.000Z',
        );
      },
    });
    // Lähetetty, mutta maksu on auki: kuukausi on avattuna.
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    expect(ilmoitus).toHaveTextContent('muutettu merkinnän jälkeen');
  });

  it('ilmoitettu summa eroaa kirjanpidosta: samana päivänä muutettu ajo huomataan', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen({
        PalkatErillisilmoitukset: '{"2026-04":{"pvm":"2026-04-01","sava":5000}}',
      }),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    expect(ilmoitus).toHaveTextContent('Ilmoituksessa: sairausvakuutusmaksu 50,00 €');
    expect(ilmoitus).toHaveTextContent('Kirjanpidossa nyt: sairausvakuutusmaksu 57,68 €');
  });

  it('merkintä tallentaa ladatun tiedoston summan, ei myöhemmin muuttunutta', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const lataukset = seuraaLatauksia();
    const { user, client } = await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    await user.click(within(ilmoitus).getByRole('button', { name: 'Lataa XML' }));
    await waitFor(() => expect(lataukset.nimet).toHaveLength(1));
    // Toinen ikkuna lisää kuukaudelle palkanmaksun latauksen jälkeen.
    await tallennaPalkkaAjo(client, luonnosA('2026-04-30'), undefined, () => NYT);
    await user.click(within(ilmoitus).getByRole('button', { name: 'Merkitse lähetetyksi' }));
    await waitFor(async () =>
      expect(JSON.parse((await client.haeAsetukset()).PalkatErillisilmoitukset ?? '{}')).toEqual({
        '2026-04': { pvm: '2026-05-04', sava: 5768 },
      }),
    );
  });

  it('Ei palkanmaksua: kuukauden valinta, ilmoitus koodilla 101', async () => {
    const lataukset = seuraaLatauksia();
    const { user } = await renderRoute('/palkat', { seed: palkkaSiemen(), arrange: huhtikuunAjo });
    const valinta = await screen.findByLabelText('Kuukausi ilman palkanmaksua');
    const vaihdot = within(valinta)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(vaihdot).toContain('3/2026');
    expect(vaihdot).not.toContain('4/2026');
    expect(vaihdot).not.toContain('5/2026');
    await user.selectOptions(valinta, '2026-03');
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 3/2026' });
    expect(ilmoitus).toHaveTextContent('Ei palkanmaksua');
    expect(screen.queryByRole('region', { name: 'OmaVero 3/2026' })).not.toBeInTheDocument();
    await user.click(within(ilmoitus).getByRole('button', { name: 'Lataa XML' }));
    await waitFor(() => expect(lataukset.nimet).toEqual(['erillisilmoitus-2026-03.xml']));
    const xml = await lataukset.viimeisin();
    expect(xml).toContain('<SummaryTransactionCode>101</SummaryTransactionCode>');
    expect(xml).not.toContain('<Amount>');
  });

  it('puuttuva yhteyshenkilö estää erillisilmoituksen ja ohjaa palkka-asetuksiin', async () => {
    const { yhteyshenkilo: _y, ...ilman } = PALKAT_ASETUKSET;
    const { user } = await renderRoute('/palkat', {
      seed: palkkaSiemen({ PalkatAsetukset: JSON.stringify(ilman) }),
      arrange: huhtikuunAjo,
    });
    const ilmoitus = await screen.findByRole('region', { name: 'Erillisilmoitus 4/2026' });
    await user.click(within(ilmoitus).getByRole('button', { name: 'Lataa XML' }));
    const viesti = await within(ilmoitus).findByRole('alert');
    expect(within(viesti).getByRole('link')).toHaveAttribute('href', '/palkat/asetukset');
  });

  it('vioittunut lähetysmerkintä: ilmoitetaan eikä kirjoiteta päälle', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen({ PalkatErillisilmoitukset: '{rikki' }),
      arrange: huhtikuunAjo,
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('PalkatErillisilmoitukset');
    const ilmoitus = screen.getByRole('region', { name: 'Erillisilmoitus 4/2026' });
    expect(within(ilmoitus).getByRole('button', { name: 'Merkitse lähetetyksi' })).toBeDisabled();
  });

  it('tyhjä tila: työntekijän puuttuessa ohjataan ensin rekisteriin', async () => {
    await renderRoute('/palkat', { seed: palkkaSiemen({ PalkatTyontekijat: '' }) });
    const tyhja = await screen.findByText(/Ei vielä palkanmaksuja/);
    expect(tyhja).toHaveTextContent('Lisää ensin työntekijä');
    expect(screen.queryByRole('table', { name: 'Palkanmaksut' })).not.toBeInTheDocument();
  });

  it('tyhjä tila kertoo palkkatositteista, joilla ei ole palkkalaskentaa', async () => {
    await renderRoute('/palkat', {
      seed: palkkaSiemen(),
      arrange: async (c) => {
        const v = (tili: number, debet: number, kredit: number) => ({
          tili,
          debet: debet as Cents,
          kredit: kredit as Cents,
          pvm: '2026-03-25',
          alvKoodi: 0,
          alvProsentti: 0,
        });
        await c.luoTosite({
          pvm: '2026-03-25',
          tyyppi: TositeTyyppi.PALKKA,
          sarja: 'P',
          viennit: [v(5000, 100, 0), v(1910, 0, 100)],
        });
      },
    });
    expect(await screen.findByText(/Ei vielä palkanmaksuja/)).toBeInTheDocument();
    expect(screen.getByText(/1 palkkatosite ilman palkkalaskentaa/)).toBeInTheDocument();
    // Kuukaudelta on maksettu palkkaa: "Ei palkanmaksua" ei ole tarjolla.
    const vaihdot = within(screen.getByLabelText('Kuukausi ilman palkanmaksua'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(vaihdot).not.toContain('3/2026');
    expect(vaihdot).toContain('2/2026');
  });
});
