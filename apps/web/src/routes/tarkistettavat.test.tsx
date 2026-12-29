import { KuitinLukuKonteksti, type KuitinLukuRiippuvuudet } from '@/kuitit/useKuitinLuku';
import { lueTavut } from '@/liitteet/LiitteidenLataus';
import { asetaTasmaysSilta } from '@/tasmays/silta';
import { kiinnitaPaiva } from '@/test/kiinnitaPaiva';
import { renderRoute } from '@/test/renderRoute';
import type { KpClient } from '@penni/asiakas';
import { AlvKoodi, TositeTila, TositeTyyppi } from '@penni/engine';
import { Euro } from '@penni/euro';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

kiinnitaPaiva('2026-10-26');
afterEach(() => asetaTasmaysSilta(null));

const SEED = {
  tilit: [
    { numero: 1700, tyyppi: 'AO', nimi: { fi: 'Myyntisaamiset' } },
    { numero: 1763, tyyppi: 'AL', nimi: { fi: 'Alv-saatava' } },
    { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
    { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
    { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
    { numero: 7800, tyyppi: 'D', nimi: { fi: 'Toimistotarvikkeet' } },
  ],
  tilikaudet: [
    { alkaa: '2025-01-01', loppuu: '2025-12-31' },
    { alkaa: '2026-01-01', loppuu: '2026-12-31' },
  ],
  asetukset: {
    Nimi: 'Demo Oy',
    AlvVelvollinen: 'false',
    OletusMyyntitili: '3000',
    LaskuSaatavaTili: '1700',
    AlvVelkaTili: '2939',
  },
};

type Lisat = { tila?: number; kuitti?: boolean; tili?: number | null; tyyppi?: number };

/** Meno (tai tulo) pankista; oletuksena luonnos kuitin kanssa. */
async function lisaa(
  c: KpClient,
  pvm: string,
  otsikko: string,
  { tila = TositeTila.LUONNOS, kuitti = true, tili = 7800, tyyppi = TositeTyyppi.MENO }: Lisat = {},
) {
  const tulo = tyyppi === TositeTyyppi.TULO;
  const vienti = (numero: number, debet: boolean) => ({
    tili: numero,
    debet: Euro.fromCents(debet ? 1000 : 0),
    kredit: Euro.fromCents(debet ? 0 : 1000),
    pvm,
    alvKoodi: 0,
    alvProsentti: 0,
  });
  const t = await c.luoTosite({
    pvm,
    tyyppi,
    tila,
    sarja: '',
    otsikko,
    viennit: [...(tili === null ? [] : [vienti(tili, !tulo)]), vienti(1910, tulo)],
  });
  if (kuitti)
    await c.tallennaLiite({
      tosite: t.id,
      nimi: 'kuitti.pdf',
      tyyppi: 'application/pdf',
      luotu: `${pvm}T00:00:00.000Z`,
      data: new Uint8Array([1]),
    });
  return t;
}

const rivi = (otsikko: string) =>
  screen.getByRole('link', { name: new RegExp(`^${otsikko}`) }).closest('li') as HTMLElement;
const ruutu = (otsikko: string) =>
  screen.getByRole('checkbox', { name: new RegExp(`^Valitse ${otsikko}`) });

/** Kahvit ja Paperi valmiita, Kuitti puuttuu yhdeltä ja Tili yhdeltä. */
async function perusrivit(c: KpClient) {
  await lisaa(c, '2026-03-05', 'Paperi');
  await lisaa(c, '2026-03-01', 'Kahvit');
  await lisaa(c, '2026-03-07', 'Kuititon', { kuitti: false });
  await lisaa(c, '2026-03-09', 'Tilitön', { tili: null });
  await lisaa(c, '2025-03-09', 'Viime vuoden');
}
const avaa = (arrange = perusrivit, polku = '/tarkistettavat') =>
  renderRoute(polku, { seed: SEED, arrange });

describe('Tarkistettavat: Kirjattavat', () => {
  it('valitsee valmiit, kertoo muiden syyn ja rajaa tilikauteen', async () => {
    await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    expect(ruutu('Kahvit')).toBeChecked();
    expect(ruutu('Paperi')).toBeChecked();
    expect(ruutu('Kuititon')).not.toBeChecked();
    expect(within(rivi('Kuititon')).getByText('Kuitti puuttuu')).toBeInTheDocument();
    expect(ruutu('Tilitön')).toHaveAttribute('aria-disabled', 'true');
    expect(within(rivi('Tilitön')).getByText('Tili puuttuu')).toBeInTheDocument();
    expect(within(rivi('Kahvit')).getByText('7800 Toimistotarvikkeet')).toBeInTheDocument();
    expect(within(rivi('Kahvit')).getByText('−10,00 €')).toBeInTheDocument();
    expect(screen.queryByText('Viime vuoden')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kirjattavat (4)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Kuitti puuttuu (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kirjaa valitut (2)' })).toBeEnabled();
  });

  it('kirjaa valitut päiväjärjestyksessä ja kertoo tuloksen', async () => {
    const { user, client } = await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    await user.click(ruutu('Kuititon'));
    await user.click(ruutu('Tilitön')); // ei valittavissa
    await user.click(screen.getByRole('button', { name: 'Kirjaa valitut (3)' }));
    expect(await screen.findByText('3 tositetta kirjattu.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Näytä tositteet' })).toHaveAttribute(
      'href',
      '/tositteet',
    );
    await waitFor(() => expect(screen.queryByText('Kahvit')).not.toBeInTheDocument());
    expect(ruutu('Tilitön')).not.toBeChecked();
    const kirjatut = await client.listaaTositteet({ bucket: 'kirjanpidossa' });
    expect(
      kirjatut.sort((a, b) => a.tunniste - b.tunniste).map((t) => [t.tunniste, t.otsikko]),
    ).toEqual([
      [1, 'Kahvit'],
      [2, 'Paperi'],
      [3, 'Kuititon'],
    ]);
  });

  it('epäonnistunut rivi jää listalle syyn kanssa, muut kirjataan', async () => {
    const { user, client } = await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    const paivita = client.paivitaTosite.bind(client);
    vi.spyOn(client, 'paivitaTosite').mockImplementation(async (id, syote) => {
      if (syote.otsikko === 'Kahvit') throw new Error('verkko');
      return paivita(id, syote);
    });
    await user.click(screen.getByRole('button', { name: 'Kirjaa valitut (2)' }));
    expect(
      await screen.findByText('1 tosite kirjattu. 1 ei onnistunut, syy näkyy rivillä.'),
    ).toBeInTheDocument();
    expect(within(rivi('Kahvit')).getByText('Tallennus epäonnistui.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Paperi')).not.toBeInTheDocument());
  });

  it('valitse kaikki ottaa mukaan katsottavat mutta ei estettyjä', async () => {
    const { user } = await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    const kaikki = screen.getByRole('checkbox', { name: 'Valitse kaikki' });
    await user.click(kaikki);
    expect(screen.getByRole('button', { name: 'Kirjaa valitut (3)' })).toBeEnabled();
    await user.click(kaikki);
    expect(screen.getByRole('button', { name: 'Kirjaa valitut (0)' })).toBeDisabled();
  });

  it('näppäimistö: nuolet, välilyönti, Enter ja ⌘Enter', async () => {
    const { user, router, client } = await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    await user.keyboard('{ArrowDown}');
    expect(ruutu('Kahvit')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown} ');
    expect(ruutu('Kuititon')).toHaveFocus();
    expect(ruutu('Kuititon')).toBeChecked();
    await user.keyboard('{ArrowDown}{ArrowDown} '); // viimeinen: estetty, ei valinnu
    expect(ruutu('Tilitön')).toHaveFocus();
    expect(ruutu('Tilitön')).not.toBeChecked();
    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/tositteet\/\d+$/));

    // Paluu: rivi ja valinnat ovat ennallaan.
    await user.click(
      await screen.findByRole('link', { name: 'Tarkistettavat, takaisin listalle' }),
    );
    await waitFor(() => expect(ruutu('Kuititon')).toHaveFocus());
    expect(ruutu('Kuititon')).toBeChecked();
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(await screen.findByText('3 tositetta kirjattu.')).toBeInTheDocument();
    expect(await client.listaaTositteet({ bucket: 'kirjanpidossa' })).toHaveLength(3);
  });

  it('⌘Enter kirjaa myös heti Valitse kaikki -ruudun jälkeen', async () => {
    const { user } = await avaa();
    await screen.findByRole('link', { name: /^Kahvit/ });
    await user.click(screen.getByRole('checkbox', { name: 'Valitse kaikki' }));
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(await screen.findByText('3 tositetta kirjattu.')).toBeInTheDocument();
  });

  it('tositesivun Seuraava kulkee tätä listaa, ja poiston jälkeen palataan listalle', async () => {
    const { user, router } = await avaa();
    await user.click(await screen.findByRole('link', { name: /^Kahvit/ }));
    await user.click(await screen.findByRole('button', { name: 'Seuraava tosite' }));
    expect(await screen.findByDisplayValue('Paperi')).toBeInTheDocument();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Poista' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/tarkistettavat'));
    await waitFor(() => expect(screen.queryByText('Paperi')).not.toBeInTheDocument());
  });

  it('laskuluonnos ohjataan laskun sivulle eikä sitä kirjata täältä', async () => {
    const { user, client } = await avaa(async (c) => {
      await lisaa(c, '2026-03-01', 'Kahvit');
      await c.tallennaMyyntilasku({
        pvm: '2026-03-02',
        otsikko: 'Suunnittelu',
        luonnos: true,
        rivit: [{ myyntiKpl: 1, aNetto: 100, alvKoodi: AlvKoodi.EIALV, alvProsentti: 0 }],
      });
    });
    await screen.findByRole('link', { name: /^Kahvit/ });
    expect(ruutu('Suunnittelu')).toHaveAttribute('aria-disabled', 'true');
    const [lasku] = await client.listaaLaskuluonnokset();
    expect(screen.getByRole('link', { name: 'Kirjataan laskun sivulla' })).toHaveAttribute(
      'href',
      `/myyntilaskut/${lasku?.tosite}`,
    );
    await user.click(screen.getByRole('checkbox', { name: 'Valitse kaikki' }));
    expect(screen.getByRole('button', { name: /^Kirjaa valitut/ })).toHaveTextContent('(0)');
  });

  it('tyhjä tila ohjaa tiliotteen tuontiin tai uuteen tositteeseen', async () => {
    const { unmount } = await avaa(async () => {});
    expect(await screen.findByText('Ei kirjattavia luonnoksia.')).toBeInTheDocument();
    const sivu = () => within(screen.getByRole('region', { name: 'tarkistettavat' }));
    expect(sivu().getByRole('link', { name: 'Uusi tosite' })).toBeInTheDocument();
    unmount();
    asetaTasmaysSilta({} as never);
    await avaa(async () => {});
    await screen.findByText('Ei kirjattavia luonnoksia.');
    expect(sivu().getByRole('link', { name: 'Tuo tiliote' })).toBeInTheDocument();
  });

  it('sivupalkki kertoo kirjattavien määrän', async () => {
    await avaa(perusrivit, '/tositteet');
    expect(
      await screen.findByRole('link', { name: 'Tarkistettavat 4 kirjattavaa' }),
    ).toBeInTheDocument();
  });
});

describe('Tarkistettavat: Kuitti puuttuu', () => {
  const KUITIT = '/tarkistettavat?nayta=kuitit';
  async function kuitittomat(c: KpClient) {
    await lisaa(c, '2026-03-01', 'Kahvit');
    await lisaa(c, '2026-03-05', 'VERKKOKAUPPA.COM OYJ HELSINKI', {
      kuitti: false,
      tila: TositeTila.KIRJANPIDOSSA,
    });
    await lisaa(c, '2026-03-07', 'Luonnososto', { kuitti: false });
    await lisaa(c, '2026-03-08', 'Myynti', {
      kuitti: false,
      tyyppi: TositeTyyppi.TULO,
      tili: 3000,
    });
  }
  const tiedosto = () => new File(['kuitti'], 'kuitti.pdf', { type: 'application/pdf' });

  it('näyttää luonnokset ja kirjatut ostot ilman kuittia; Gmail-haku avautuu uuteen ikkunaan', async () => {
    await avaa(kuitittomat, KUITIT);
    const linkki = within(await screen.findByRole('list', { name: 'Kuitti puuttuu' }));
    expect(linkki.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('Myynti')).not.toBeInTheDocument();
    const haku = within(rivi('VERKKOKAUPPA')).getByRole('link', { name: /^Etsi sähköpostista/ });
    expect(haku).toHaveAttribute(
      'href',
      `https://mail.google.com/mail/u/0/#search/${encodeURIComponent('verkkokauppa after:2026/02/23 before:2026/03/11')}`,
    );
    expect(haku).toHaveAttribute('target', '_blank');
    expect(haku).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByText(/Penni ei lue sähköpostiasi/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Kirjaa valitut/ })).not.toBeInTheDocument();
  });

  it('muu sähköposti: hakusanat kopioidaan, ja valinta muistetaan', async () => {
    const { user, unmount } = await avaa(kuitittomat, KUITIT);
    await user.click(await screen.findByRole('button', { name: 'Muu' }));
    await user.click(
      within(rivi('VERKKOKAUPPA')).getByRole('button', { name: /^Etsi sähköpostista/ }),
    );
    expect(await navigator.clipboard.readText()).toBe('verkkokauppa');
    expect(
      screen.getByText('Hakusanat kopioitu: verkkokauppa. Liitä ne sähköpostisi hakuun.'),
    ).toBeInTheDocument();
    unmount();
    await avaa(kuitittomat, KUITIT);
    expect(await screen.findByRole('button', { name: 'Muu' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('kuitin voi valita tai pudottaa riville, ja rivi poistuu listalta', async () => {
    const { user, client } = await avaa(kuitittomat, KUITIT);
    await user.upload(await screen.findByLabelText('Lisää kuitti: Luonnososto'), tiedosto());
    expect(await screen.findByText('Kuitti lisätty: Luonnososto.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Luonnososto')).not.toBeInTheDocument());

    fireEvent.drop(rivi('VERKKOKAUPPA'), {
      dataTransfer: { files: [tiedosto()], types: ['Files'] },
    });
    expect(await screen.findByText('Kuitteja ei puutu.')).toBeInTheDocument();
    const kaikki = await client.listaaTositteet({ bucket: 'kirjanpidossa' });
    expect(kaikki.find((t) => t.otsikko?.startsWith('VERKKO'))?.liitteita).toBe(1);
  });

  it('Gmail-haun jälkeen rivi neuvoo, miten löytynyt kuitti tuodaan', async () => {
    const { user } = await avaa(kuitittomat, KUITIT);
    await screen.findByRole('link', { name: /^VERKKOKAUPPA/ });
    const haku = within(rivi('VERKKOKAUPPA')).getByRole('link', { name: /^Etsi sähköpostista/ });
    haku.addEventListener('click', (e) => e.preventDefault()); // jsdom ei avaa ikkunoita
    await user.click(haku);
    expect(within(rivi('VERKKOKAUPPA')).getByText(/^Löytyikö\? Lataa PDF/)).toBeInTheDocument();
    expect(within(rivi('Luonnososto')).queryByText(/^Löytyikö/)).not.toBeInTheDocument();
  });

  it('lukitun kauden tositteelle ei voi lisätä kuittia', async () => {
    await avaa(async (c) => {
      await kuitittomat(c);
      await c.paivitaAsetukset({ TilitPaatetty: '2026-03-31' });
    }, KUITIT);
    await screen.findByRole('link', { name: /^VERKKOKAUPPA/ });
    expect(
      within(rivi('VERKKOKAUPPA')).getByText('Kausi on lukittu, joten kuittia ei voi lisätä.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Lisää kuitti: VERKKO/)).not.toBeInTheDocument();
    // Luonnos ei ole vielä kirjanpidossa, joten sille voi.
    expect(screen.getByLabelText('Lisää kuitti: Luonnososto')).toBeInTheDocument();
  });

  it('Seuraava kulkee luonnoksesta kirjattuun, ja takaisin tullaan samalle välilehdelle', async () => {
    const { user, router } = await avaa(kuitittomat, KUITIT);
    await user.click(await screen.findByRole('link', { name: /^Luonnososto/ }));
    await user.click(await screen.findByRole('button', { name: 'Seuraava tosite' }));
    expect(await screen.findByDisplayValue(/^VERKKOKAUPPA/)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Tarkistettavat, takaisin listalle' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ nayta: 'kuitit' }));
  });

  it('välilehti on osoitteessa, ja tuntematon arvo putoaa oletukseen', async () => {
    const { user, router } = await avaa(kuitittomat, '/tarkistettavat?nayta=roska');
    await user.click(await screen.findByRole('button', { name: 'Kuitti puuttuu (2)' }));
    expect(router.state.location.search).toEqual({ nayta: 'kuitit' });
  });
});

describe('Tarkistettavat: puuttuva kuitti luetaan', () => {
  const ALV_SEED = {
    ...SEED,
    tilit: [
      ...SEED.tilit,
      { numero: 7200, tyyppi: 'D', nimi: { fi: 'Matkat' }, alvlaji: 21, alvprosentti: 13.5 },
      { numero: 7530, tyyppi: 'DH', nimi: { fi: 'Edustus' } },
    ],
    asetukset: { ...SEED.asetukset, AlvVelvollinen: 'true' },
  };
  /** Tekstikerros on tiedoston sisältö; malli puuttuu kuten selaimessa ilman näytönohjainta. */
  const LUKU: KuitinLukuRiippuvuudet = {
    pdfTeksti: async (pdf) => new TextDecoder().decode(await lueTavut(pdf as File)),
    rasteroiPdf: async (pdf) => pdf,
    malli: () => ({
      saatavilla: async () => false,
      lataa: async () => {},
      tulkitse: async () => '',
    }),
    ymparisto: () => ({
      latausAsetukset: { selainValimuisti: true },
      onkoLupa: async () => false,
      annaLupa: async () => {},
    }),
  };
  const kuitti = (summa: string, alv = 'Alv 13,5 % 1,19', valuutta = 'EUR') =>
    new File(
      [`Junamatkat Pohjola Oy\nPäiväys 07.03.2026\n${alv}\nYhteensä ${valuutta} ${summa}`],
      'kuitti.pdf',
      { type: 'application/pdf' },
    );
  const kuva = () => new File(['x'], 'kuitti.jpg', { type: 'image/jpeg' });

  /** Junamatka 10,00 € ilman kuittia; `tili` ja `tila` testin mukaan. */
  async function avaaJuna(
    lisat: Lisat = {},
    luku = LUKU,
    muuta: (c: KpClient) => Promise<unknown> = async () => {},
  ) {
    let id = 0;
    const nakyma = await renderRoute('/tarkistettavat?nayta=kuitit', {
      seed: ALV_SEED,
      arrange: async (c) => {
        id = (await lisaa(c, '2026-03-07', 'Juna', { kuitti: false, tili: 7200, ...lisat })).id;
        await muuta(c);
      },
      wrapper: (lapset) => (
        <KuitinLukuKonteksti.Provider value={luku}>{lapset}</KuitinLukuKonteksti.Provider>
      ),
    });
    const kentta = await screen.findByLabelText('Lisää kuitti: Juna');
    const { user, client } = nakyma;
    return {
      ...nakyma,
      anna: (f: File) => user.upload(kentta, f),
      viennit: async () =>
        (await client.haeTosite(id))?.viennit.map((v) => [
          v.tili,
          v.debet,
          v.kredit,
          v.alvProsentti,
        ]),
      liitteita: async () => (await client.haeLiitteet(id)).length,
    };
  }
  const ALUSSA = [
    [7200, 1000, 0, 0],
    [1910, 0, 1000, 0],
  ];

  it('täsmäävä kuitti täyttää luonnoksen alv:n, ja viennit täsmäävät', async () => {
    const { anna, viennit, liitteita } = await avaaJuna();
    await anna(kuitti('10,00'));
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv 13,5 % täytetty.'),
    ).toBeInTheDocument();
    expect(await viennit()).toEqual([
      [7200, 881, 0, 13.5],
      [1763, 119, 0, 13.5],
      [1910, 0, 1000, 0],
    ]);
    expect(await liitteita()).toBe(1);
  });

  it('eri summa kysytään, eikä Peruuta tallenna mitään', async () => {
    const { user, anna, viennit, liitteita } = await avaaJuna();
    await anna(kuitti('9,90'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Kuitin summa on 9,90 €, pankissa 10,00 €. Onko tämä oikea kuitti?',
    );
    expect(await liitteita()).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Peruuta' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await liitteita()).toBe(0);
    expect(await viennit()).toEqual(ALUSSA);
  });

  it('Lisää silti tallentaa kuitin ilman alv:tä, eikä luonnosta valita valmiiksi', async () => {
    const { user, anna, viennit, liitteita } = await avaaJuna();
    await anna(kuitti('9,90'));
    await user.click(await screen.findByRole('button', { name: 'Lisää silti' }));
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv:ta ei täytetty, tarkista se.'),
    ).toBeInTheDocument();
    expect(await liitteita()).toBe(1);
    expect(await viennit()).toEqual(ALUSSA);
    await user.click(screen.getByRole('button', { name: /^Kirjattavat/ }));
    expect(await screen.findByText('Kuitin summa ei täsmää')).toBeInTheDocument();
    expect(ruutu('Juna')).not.toBeChecked();
  });

  it('vieraan valuutan kuitin summaa ei verrata', async () => {
    const { anna, liitteita } = await avaaJuna();
    await anna(kuitti('11,50', 'Alv 0', 'USD'));
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv:ta ei löytynyt kuitista, tarkista se.'),
    ).toBeInTheDocument();
    expect(await liitteita()).toBe(1);
  });

  it('kuva ilman lukumallia tallennetaan, ja alv pyydetään tarkistamaan', async () => {
    const { anna, viennit, liitteita } = await avaaJuna();
    await anna(kuva());
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv:ta ei löytynyt kuitista, tarkista se.'),
    ).toBeInTheDocument();
    expect(await liitteita()).toBe(1);
    expect(await viennit()).toEqual(ALUSSA);
  });

  it('alv:stä ei puhuta, kun yritys ei ole alv-velvollinen', async () => {
    const { anna, viennit } = await avaaJuna({}, LUKU, (c) =>
      c.paivitaAsetukset({ AlvVelvollinen: 'false' }),
    );
    await anna(kuitti('10,00'));
    expect(await screen.findByText('Kuitti lisätty: Juna.')).toBeInTheDocument();
    expect(await viennit()).toEqual(ALUSSA);
  });

  it('edustuskulusta ei vähennetä alv:tä', async () => {
    const { anna, viennit } = await avaaJuna({ tili: 7530 });
    await anna(kuitti('10,00'));
    expect(await screen.findByText('Kuitti lisätty: Juna.')).toBeInTheDocument();
    expect(await viennit()).toEqual([
      [7530, 1000, 0, 0],
      [1910, 0, 1000, 0],
    ]);
  });

  it('kirjatun tositteen viennit säilyvät, ja puuttuva alv kerrotaan', async () => {
    const { anna, viennit, liitteita } = await avaaJuna({ tila: TositeTila.KIRJANPIDOSSA });
    await anna(kuitti('10,00'));
    expect(
      await screen.findByText(
        'Kuitti lisätty: Juna. Kuitissa on alv 13,5 %, jota ei ole kirjattu. Avaa tosite ja tarkista.',
      ),
    ).toBeInTheDocument();
    expect(await viennit()).toEqual(ALUSSA);
    expect(await liitteita()).toBe(1);
  });

  it('käyttäjän valitsemaan alv:hen ei kosketa', async () => {
    const { anna, viennit, client } = await avaaJuna();
    const [t] = await client.listaaTositteet({ bucket: 'luonnos' });
    if (!t) throw new Error('luonnos');
    const { id, tunniste: _, liitteita: __, ...syote } = t;
    const omat = t.viennit.map((v) => (v.tili === 7200 ? { ...v, alvKoodi: 21 } : v));
    await client.paivitaTosite(id, { ...syote, viennit: omat });
    await anna(kuitti('10,00'));
    expect(await screen.findByText('Kuitti lisätty: Juna.')).toBeInTheDocument();
    expect(await viennit()).toEqual(ALUSSA);
  });

  it('luku näkyy rivillä eikä estä muita rivejä', async () => {
    let valmis = () => {};
    const { user, anna, client } = await avaaJuna(
      {},
      {
        ...LUKU,
        // Vain ensimmäinen luku jää odottamaan.
        pdfTeksti: (pdf) =>
          new Promise((r) => {
            const lue = () => r(LUKU.pdfTeksti(pdf));
            if (valmis.name === 'lue') lue();
            else valmis = lue;
          }),
      },
      async (c) => {
        await lisaa(c, '2026-03-05', 'Paperi', { kuitti: false });
      },
    );
    await anna(kuitti('10,00'));
    expect(await within(rivi('Juna')).findByText('Luetaan…')).toBeInTheDocument();
    expect(screen.getByLabelText('Lisää kuitti: Juna')).toBeDisabled();
    await user.upload(screen.getByLabelText('Lisää kuitti: Paperi'), kuitti('10,00'));
    expect(
      await screen.findByText('Kuitti lisätty: Paperi. Alv 13,5 % täytetty.'),
    ).toBeInTheDocument();
    const juna = (await client.listaaTositteet({ bucket: 'luonnos' })).find(
      (t) => t.otsikko === 'Juna',
    );
    expect(juna?.liitteita).toBe(0);
    valmis();
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv 13,5 % täytetty.'),
    ).toBeInTheDocument();
  });

  it('valokuva luetaan mallilla, kun käyttäjä antaa rivillä luvan', async () => {
    const teksti = 'Junamatkat Pohjola Oy\nAlv 13,5 % 1,19\nYhteensä EUR 10,00';
    const { user, anna, viennit } = await avaaJuna(
      {},
      {
        ...LUKU,
        malli: () => ({
          saatavilla: async () => true,
          lataa: async () => {},
          tulkitse: async () => teksti,
        }),
      },
    );
    await anna(kuva());
    await user.click(await within(rivi('Juna')).findByRole('button', { name: 'Lataa ja lue' }));
    expect(
      await screen.findByText('Kuitti lisätty: Juna. Alv 13,5 % täytetty.'),
    ).toBeInTheDocument();
    expect(await viennit()).toHaveLength(3);
  });
});
