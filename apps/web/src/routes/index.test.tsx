import { OLETUS_SYOTE } from '@/client/luoSiemen';
import { kiinnitaPaiva } from '@/test/kiinnitaPaiva';
import { renderRoute } from '@/test/renderRoute';
import { valitseTilikausi } from '@/test/valitseTilikausi';
import { TositeTila, TositeTyyppi } from '@penni/engine';
import { Euro } from '@penni/euro';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const demo = vi.hoisted(() => ({ DEMO: false }));
vi.mock('@/demo/tila', async (orig) => ({
  ...(await orig<typeof import('@/demo/tila')>()),
  get DEMO() {
    return demo.DEMO;
  },
}));

const SEED = {
  tilit: [
    { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
    { numero: 2371, tyyppi: 'T', nimi: { fi: 'Tilikauden tulos' } },
    { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
  ],
  tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
  asetukset: { Nimi: 'Demo Oy', AlvVelvollinen: 'false' },
};

describe('Kojelauta', () => {
  it('shows brand + KPI labels and renders a recent finalized voucher', async () => {
    // Seed a finalized sale BEFORE mount (1910 debet / 3000 kredit, 124,00 €) so the recent-list
    // query observes it on its first run.
    await renderRoute('/', {
      seed: SEED,
      arrange: async (client) => {
        await client.luoTosite({
          pvm: '2026-03-02',
          tyyppi: 200,
          sarja: '',
          tila: 100,
          viennit: [
            {
              tili: 1910,
              debet: Euro.fromCents(12_400),
              kredit: Euro.fromCents(0),
              pvm: '2026-03-02',
              alvKoodi: 0,
              alvProsentti: 0,
            },
            {
              tili: 3000,
              debet: Euro.fromCents(0),
              kredit: Euro.fromCents(12_400),
              pvm: '2026-03-02',
              alvKoodi: 0,
              alvProsentti: 0,
            },
          ],
        });
      },
    });

    expect(await screen.findByText('Penni')).toBeInTheDocument();
    // KPI-kortti, saldotaulun tulosrivi ja seedin samanniminen tili.
    expect(screen.getAllByText('Tilikauden tulos').length).toBeGreaterThan(0);
    expect(screen.getByText('Pankki')).toBeInTheDocument();
    // Recent list shows the seeded voucher (after the query settles): a "Tulo" row whose summa cell
    // displays 124,00 €. (The KPI figure may coincide, so assert against the row's cell.)
    const rivi = await screen.findByText('Tulo');
    const summasolu = rivi.closest('tr')?.querySelector('td:last-child');
    await waitFor(() => expect(summasolu).toHaveTextContent('124,00 €'));
  });

  it('viimeisimmän tositteen rivin klikkaus avaa tositteen', async () => {
    const { user, router } = await renderRoute('/', {
      seed: SEED,
      arrange: async (client) => {
        await client.luoTosite({
          pvm: '2026-03-02',
          tyyppi: 200,
          sarja: '',
          tila: 100,
          otsikko: 'Klikattava myynti',
          viennit: [
            {
              tili: 1910,
              debet: Euro.fromCents(500),
              kredit: Euro.fromCents(0),
              pvm: '2026-03-02',
              alvKoodi: 0,
              alvProsentti: 0,
            },
            {
              tili: 3000,
              debet: Euro.fromCents(0),
              kredit: Euro.fromCents(500),
              pvm: '2026-03-02',
              alvKoodi: 0,
              alvProsentti: 0,
            },
          ],
        });
      },
    });
    const rivi = (await screen.findByText(/Klikattava myynti/)).closest('tr') as HTMLElement;
    await user.click(rivi);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/tositteet\/\d+$/));
  });

  it('näyttää saldotaulun, Kaikki tositteet -linkin ja vain valitun kauden tositteet', async () => {
    const kaksiKautta = {
      ...SEED,
      tilikaudet: [{ alkaa: '2025-01-01', loppuu: '2025-12-31' }, ...SEED.tilikaudet],
    };
    const myynti = (pvm: string, snt: number, otsikko: string) => ({
      pvm,
      tyyppi: 200,
      sarja: '',
      tila: 100,
      otsikko,
      viennit: [
        {
          tili: 1910,
          debet: Euro.fromCents(snt),
          kredit: Euro.fromCents(0),
          pvm,
          alvKoodi: 0,
          alvProsentti: 0,
        },
        {
          tili: 3000,
          debet: Euro.fromCents(0),
          kredit: Euro.fromCents(snt),
          pvm,
          alvKoodi: 0,
          alvProsentti: 0,
        },
      ],
    });
    const { user } = await renderRoute('/', {
      seed: kaksiKautta,
      arrange: async (client) => {
        await client.luoTosite(myynti('2025-05-02', 700, 'Viime vuoden myynti'));
        await client.luoTosite(myynti('2026-03-02', 12_400, 'Tämän vuoden myynti'));
      },
    });
    expect(await screen.findByText(/Tämän vuoden myynti/)).toBeInTheDocument();
    expect(screen.queryByText(/Viime vuoden myynti/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kaikki tositteet' })).toHaveAttribute(
      'href',
      '/tositteet',
    );

    const saldot = screen.getByRole('table', { name: 'saldot' });
    expect(within(saldot).getByText('Vastaavaa')).toBeInTheDocument();
    expect(within(saldot).getByText('Tuloslaskelma')).toBeInTheDocument();
    // Pankki kumulatiivisesti (7 + 124 €), myynti vain tältä kaudelta.
    await waitFor(() =>
      expect(within(saldot).getByRole('link', { name: /1910/ }).closest('tr')).toHaveTextContent(
        '131,00 €',
      ),
    );
    expect(within(saldot).getByRole('link', { name: /3000/ }).closest('tr')).toHaveTextContent(
      '124,00 €',
    );

    await valitseTilikausi(user, '2025');
    expect(await screen.findByText(/Viime vuoden myynti/)).toBeInTheDocument();
    expect(screen.queryByText(/Tämän vuoden myynti/)).not.toBeInTheDocument();
  });

  // Tuonti lukee tiedoston levyltä työpöytäsillan kautta; selaimessa napin ei kuulu näkyä.
  afterEach(() => {
    window.penni = undefined;
  });

  it('ei näytä Kitsas-tuonnin painiketta pelkässä selaimessa', async () => {
    await renderRoute('/', { seed: SEED });
    // Päätoiminnot ovat ylimpänä; tiliotteen tuonti lukee levyltä, joten sekin puuttuu selaimesta.
    const toiminnot = within(await screen.findByRole('list', { name: 'Päätoiminnot' }));
    expect(toiminnot.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/tositteet/uusi',
      '/myyntilaskut/uusi',
      '/tekoaly',
    ]);
    expect(screen.queryByRole('link', { name: 'Tuo Kitsas-kirjanpito' })).not.toBeInTheDocument();
  });

  it.each([
    { nimi: 'Kertynyt alv', myynninVero: 25_50, summa: '20,40 €' },
    { nimi: 'Palautettava alv', myynninVero: 0, summa: '5,10 €' },
  ])('$nimi on myynnin vero miinus vähennettävä', async ({ nimi, myynninVero, summa }) => {
    const vienti = (tili: number, debet: number, kredit: number) => ({
      tili,
      debet: Euro.fromCents(debet),
      kredit: Euro.fromCents(kredit),
      pvm: '2026-03-02',
      alvKoodi: 0,
      alvProsentti: 0,
    });
    await renderRoute('/', {
      seed: {
        ...SEED,
        tilit: [
          ...SEED.tilit,
          { numero: 1763, tyyppi: 'AL', nimi: { fi: 'Alv-saamiset' } },
          { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
        ],
      },
      arrange: async (client) => {
        await client.luoTosite({
          pvm: '2026-03-02',
          tyyppi: 200,
          sarja: '',
          tila: 100,
          viennit: [
            vienti(1910, myynninVero, 0),
            ...(myynninVero > 0 ? [vienti(2939, 0, myynninVero)] : []),
            vienti(1763, 5_10, 0),
            vienti(1910, 0, 5_10 + myynninVero),
            vienti(3000, myynninVero, 0),
          ],
        });
      },
    });
    const kortti = (await screen.findByText(nimi)).parentElement as HTMLElement;
    await waitFor(() => expect(kortti).toHaveTextContent(summa));
  });

  it('uusi kirja kertoo mistä aloittaa, ei nollia eikä myöhässä olevaa alv-ilmoitusta', async () => {
    const alvKirja = { ...SEED, asetukset: { ...SEED.asetukset, AlvVelvollinen: 'true' } };
    await renderRoute('/', { seed: alvKirja });
    expect(await screen.findByText('Mistä aloitetaan?')).toBeInTheDocument();
    const sivu = within(screen.getByLabelText('kojelauta'));
    expect(sivu.getByRole('link', { name: 'Uusi tosite' })).toBeInTheDocument();
    expect(screen.queryByText('Kertynyt alv')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('huomiot')).not.toBeInTheDocument();
  });

  describe('kirja, jossa on vasta luonnoksia', () => {
    kiinnitaPaiva('2026-11-05');
    it('alv lasketaan ensimmäisen luonnoksen kaudesta, ei tammikuusta', async () => {
      await renderRoute('/', {
        seed: { ...SEED, asetukset: { ...SEED.asetukset, AlvVelvollinen: 'true' } },
        arrange: async (c) => {
          await c.luoTosite({
            tyyppi: TositeTyyppi.MENO,
            tila: TositeTila.LUONNOS,
            pvm: '2026-10-03',
            sarja: '',
            otsikko: 'Pilvikone Oy',
            viennit: [],
          });
        },
      });
      expect(await screen.findByText('Yksi luonnos odottaa kirjausta')).toBeInTheDocument();
      expect(screen.queryByText('Alv-ilmoitus on myöhässä')).not.toBeInTheDocument();
    });
  });

  it('tarjoaa Kitsas-tuontia työpöydällä vain tyhjään kirjaan', async () => {
    window.penni = {
      valitseJaLue: async () => null,
      tuo: async () => null,
      avaaKirja: async () => undefined,
    };
    await renderRoute('/', { seed: SEED });
    const linkki = await screen.findByRole('link', { name: 'Tuo Kitsas-kirjanpito' });
    expect(linkki).toHaveAttribute('href', '/tuonti');
    cleanup();

    await renderRoute('/', {
      seed: SEED,
      arrange: async (c) => {
        await c.luoTosite({
          tyyppi: TositeTyyppi.MUISTIO,
          tila: TositeTila.LUONNOS,
          pvm: '2026-03-01',
          sarja: '',
          otsikko: 'Alkanut kirjanpito',
          viennit: [],
        });
      },
    });
    await screen.findByText('Yksi luonnos odottaa kirjausta');
    expect(screen.queryByRole('link', { name: 'Tuo Kitsas-kirjanpito' })).not.toBeInTheDocument();
  });

  it('näyttää tulot ja kulut Sankeyna ja suurimmat erät renkaina', async () => {
    await renderRoute('/', {
      seed: {
        ...SEED,
        tilit: [...SEED.tilit, { numero: 7690, tyyppi: 'D', nimi: { fi: 'Atk-laitteet' } }],
      },
      arrange: async (client) => {
        const vienti = (tili: number, debet: number, kredit: number) => ({
          tili,
          debet: Euro.fromCents(debet),
          kredit: Euro.fromCents(kredit),
          pvm: '2026-03-02',
          alvKoodi: 0,
          alvProsentti: 0,
        });
        await client.luoTosite({
          pvm: '2026-03-02',
          tyyppi: 200,
          sarja: '',
          tila: 100,
          viennit: [vienti(1910, 1_000_00, 0), vienti(3000, 0, 1_000_00)],
        });
        await client.luoTosite({
          pvm: '2026-03-03',
          tyyppi: 100,
          sarja: '',
          tila: 100,
          viennit: [vienti(7690, 250_00, 0), vienti(1910, 0, 250_00)],
        });
      },
    });

    const virta = await screen.findByRole('region', { name: 'tulot ja kulut' });
    await waitFor(() =>
      expect(within(virta).getByRole('img')).toHaveAccessibleName(
        'Tulot: Myynti 1\u00a0000\u00a0€. Kulut: Atk-laitteet 250\u00a0€, Tulos 750\u00a0€.',
      ),
    );
    const kulut = within(screen.getByRole('region', { name: 'jakauma' })).getByRole('list', {
      name: 'Kulut',
    });
    expect(kulut).toHaveTextContent('Atk-laitteet');
    expect(kulut).toHaveTextContent(/250\s€\s*100\s%/);
  });

  it('näyttää tuloslaskelmakortin: tulos, vähennettävä alv ja kertymä kuukausittain', async () => {
    await renderRoute('/', {
      seed: {
        ...SEED,
        tilit: [
          ...SEED.tilit,
          { numero: 1763, tyyppi: 'AL', nimi: { fi: 'Arvonlisäverosaatavat' } },
          { numero: 7690, tyyppi: 'D', nimi: { fi: 'Atk-laitteet' } },
        ],
      },
      arrange: async (client) => {
        const vienti = (pvm: string, tili: number, debet: number, kredit: number) => ({
          tili,
          debet: Euro.fromCents(debet),
          kredit: Euro.fromCents(kredit),
          pvm,
          alvKoodi: 0,
          alvProsentti: 0,
        });
        await client.luoTosite({
          pvm: '2026-01-15',
          tyyppi: 200,
          sarja: '',
          tila: 100,
          viennit: [vienti('2026-01-15', 1910, 400_00, 0), vienti('2026-01-15', 3000, 0, 400_00)],
        });
        await client.luoTosite({
          pvm: '2026-03-03',
          tyyppi: 100,
          sarja: '',
          tila: 100,
          viennit: [
            vienti('2026-03-03', 7690, 100_00, 0),
            vienti('2026-03-03', 1763, 25_50, 0),
            vienti('2026-03-03', 1910, 0, 125_50),
          ],
        });
      },
    });

    const kortti = await screen.findByRole('region', { name: 'tuloslaskelma' });
    const taulu = await within(kortti).findByRole('table');
    const kuukausi = (nimi: string) =>
      within(taulu).getByRole('rowheader', { name: nimi }).closest('tr');
    expect(kuukausi('Tammikuu 2026')).toHaveTextContent(/400,00\s€/);
    expect(kuukausi('Helmikuu 2026')).toHaveTextContent(/400,00\s€/);
    expect(kuukausi('Maaliskuu 2026')).toHaveTextContent(/300,00\s€/);
    expect(kortti).toHaveTextContent(/Tilikauden tulos300,00\s€/);
    expect(kortti).toHaveTextContent(/Vähennettävä ALV25,50\s€/);
  });
});

describe('Tervetuloa-näkymä', () => {
  afterEach(() => {
    window.penni = undefined;
    demo.DEMO = false;
  });

  const OLETUSKIRJA = { ...SEED, asetukset: { ...SEED.asetukset, Nimi: OLETUS_SYOTE.nimi } };
  const tosite = (tila: number, pvm = '2026-03-02') => ({
    pvm,
    tyyppi: 100,
    sarja: '',
    tila,
    viennit: [],
  });

  it('korvaa kojelaudan, kun kirjassa ei ole tilejä', async () => {
    await renderRoute('/');
    expect(await screen.findByRole('heading', { name: 'Tervetuloa Penniin' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Luo kirjanpito' })).toHaveAttribute(
      'href',
      '/uusikirjanpito',
    );
    expect(screen.getByRole('link', { name: 'Kokeile esimerkkikirjanpitoa' })).toHaveAttribute(
      'href',
      'https://demo.penni.pro',
    );
    expect(screen.queryByLabelText('kojelauta')).not.toBeInTheDocument();
    expect(screen.queryByText('Kertynyt alv')).not.toBeInTheDocument();
    // Tiedostotoiminnot vain työpöydällä.
    expect(screen.queryByRole('button', { name: 'Avaa kirjanpito…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tuo Kitsaksesta' })).not.toBeInTheDocument();
  });

  it('näkyy koskemattomalle oletuskirjalle', async () => {
    await renderRoute('/', { seed: OLETUSKIRJA });
    expect(await screen.findByRole('heading', { name: 'Tervetuloa Penniin' })).toBeInTheDocument();
  });

  it('työpöydällä avaa kirjan ja vie Kitsas-tuontiin', async () => {
    const valitseKirja = vi.fn(async () => undefined);
    window.penni = {
      kirjat: async () => ({ nykyinen: null, viimeisimmat: [] }),
      vaihdaKirja: async () => undefined,
      valitseKirja,
    } as unknown as NonNullable<typeof window.penni>;
    const { user } = await renderRoute('/');
    await user.click(await screen.findByRole('button', { name: 'Avaa kirjanpito…' }));
    expect(valitseKirja).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Tuo Kitsaksesta' })).toHaveAttribute(
      'href',
      '/tuonti',
    );
  });

  it.each([
    ['luonnos', 50, '2026-03-02'],
    ['kirjattu tosite toisella tilikaudella', 100, '2025-03-02'],
  ])('ei näy, kun oletuskirjassa on %s', async (_nimi, tila, pvm) => {
    await renderRoute('/', {
      seed: {
        ...OLETUSKIRJA,
        tilikaudet: [{ alkaa: '2025-01-01', loppuu: '2025-12-31' }, ...SEED.tilikaudet],
      },
      arrange: async (client) => {
        await client.luoTosite(tosite(tila, pvm));
      },
    });
    expect(await screen.findByLabelText('kojelauta')).toBeInTheDocument();
    expect(screen.queryByText('Tervetuloa Penniin')).not.toBeInTheDocument();
  });

  it('ei näy omalle kirjalle, vaikka siinä ei ole tositteita', async () => {
    await renderRoute('/', { seed: SEED });
    expect((await screen.findAllByText(/Demo Oy/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('kojelauta')).toBeInTheDocument();
    expect(screen.queryByText('Tervetuloa Penniin')).not.toBeInTheDocument();
  });

  it('ei näy latauksen aikana', async () => {
    await renderRoute('/', {
      seed: OLETUSKIRJA,
      arrange: async (client) => {
        vi.spyOn(client, 'listaaTositteet').mockReturnValue(new Promise(() => undefined));
      },
    });
    expect((await screen.findAllByText(OLETUS_SYOTE.nimi)).length).toBeGreaterThan(0);
    expect(await screen.findByText('Ladataan…')).toBeInTheDocument();
    expect(screen.queryByText('Tervetuloa Penniin')).not.toBeInTheDocument();
    expect(screen.queryByText('Kertynyt alv')).not.toBeInTheDocument();
  });

  it('ei näy demossa', async () => {
    demo.DEMO = true;
    await renderRoute('/', { seed: OLETUSKIRJA });
    expect((await screen.findAllByText(OLETUS_SYOTE.nimi)).length).toBeGreaterThan(0);
    expect(await screen.findByLabelText('kojelauta')).toBeInTheDocument();
    expect(screen.queryByText('Tervetuloa Penniin')).not.toBeInTheDocument();
  });
});

describe('Kojelauta — tarkistettavat', () => {
  it('luonnokset ja puuttuvat kuitit linkittävät omiin näkymiinsä', async () => {
    const pvm = '2026-03-01';
    const vienti = (tili: number, debet: number) => ({
      tili,
      debet: Euro.fromCents(debet),
      kredit: Euro.fromCents(1000 - debet),
      pvm,
      alvKoodi: 0,
      alvProsentti: 0,
    });
    await renderRoute('/', {
      seed: {
        tilit: [
          { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
          { numero: 7800, tyyppi: 'D', nimi: { fi: 'Tarvikkeet' } },
        ],
        tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
        asetukset: { Nimi: 'Demo Oy', AlvVelvollinen: 'false' },
      },
      arrange: async (c) => {
        for (const tila of [50, 100])
          await c.luoTosite({
            pvm,
            tyyppi: 100,
            tila,
            sarja: '',
            otsikko: 'Osto',
            viennit: [vienti(7800, 1000), vienti(1910, 0)],
          });
      },
    });
    const huomiot = within(await screen.findByRole('list', { name: 'huomiot' }));
    expect(await huomiot.findByText('2 kuittia puuttuu')).toBeInTheDocument();
    expect(huomiot.getByRole('link', { name: 'Näytä luonnokset' })).toHaveAttribute(
      'href',
      '/tarkistettavat',
    );
    expect(huomiot.getByRole('link', { name: 'Etsi kuitit' })).toHaveAttribute(
      'href',
      '/tarkistettavat?nayta=kuitit',
    );
  });
});
