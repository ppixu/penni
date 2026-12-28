import type { Lukumalli } from '@/kuitit/lueKuitti';
import { KuitinLukuKonteksti } from '@/kuitit/useKuitinLuku';
import { renderRoute } from '@/test/renderRoute';
import type { Tilitapahtuma } from '@penni/engine';
import type { Cents } from '@penni/euro';
import type { TasmaysAineisto, TasmaysSilta } from '@penni/luku';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  window.penni = undefined;
  window.localStorage.clear();
});

const SEED = {
  tilit: [
    { numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
    { numero: 1920, tyyppi: 'ARP', nimi: { fi: 'Toinen pankkitili' } },
    { numero: 7690, tyyppi: 'D', nimi: { fi: 'Ostot' } },
  ],
  tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
  asetukset: { Nimi: 'Demokirjat Oy' },
};

const EI_TEKSTIA = 'Tiedostossa ei ole tekstikerrosta (kuva tai skannaus).';
const LUPA = /Penni lataa lukumallin/;

const tapahtuma = (pvm: string, nimi: string, maara: number): Tilitapahtuma => ({
  pvm,
  nimi,
  maara: maara as Cents,
});

const litteraatti = (myyja: string, pvm: string, summa: string) =>
  [myyja, `Päiväys ${pvm}`, `Yhteensä EUR ${summa}`].join('\n');
const KAHVILA = litteraatti('Kahvila Aamu Oy', '02.06.2026', '15,00');
const KIRJAKAUPPA = litteraatti('Kirjakauppa Lehti Oy', '03.06.2026', '9,00');

function aineisto(...kuvat: string[]): TasmaysAineisto {
  return {
    tiliote: {
      tiedosto: '/tmp/tiliote.pdf',
      muoto: 'tapahtumat',
      tapahtumat: [
        tapahtuma('2026-06-02', 'KAHVILA AAMU', -1500),
        tapahtuma('2026-06-03', 'KIRJAKAUPPA LEHTI', -900),
      ],
    },
    kuitit: [],
    lukematta: kuvat.map((tiedosto) => ({ tiedosto, syy: EI_TEKSTIA, kuva: true })),
  };
}

/** Malli, jonka jokainen tulkinta odottaa testin vastausta (`vastaa`). */
function luoMalli(muuta: Partial<Lukumalli> = {}) {
  const odottavat: { ratkaise: (t: string) => void; hylkaa: (e: Error) => void }[] = [];
  const malli = {
    saatavilla: vi.fn(async () => true),
    lataa: vi.fn(async () => undefined),
    tulkitse: vi.fn(
      () =>
        new Promise<string>((ratkaise, hylkaa) => {
          odottavat.push({ ratkaise, hylkaa });
        }),
    ),
    ...muuta,
  };
  /** Vastaa n:nteen tulkintaan (0 = ensimmäinen), kun se on alkanut. */
  async function vastaa(n: number, vastaus: string | Error) {
    await waitFor(() => expect(odottavat.length).toBeGreaterThan(n));
    await act(async () => {
      if (typeof vastaus === 'string') odottavat[n]?.ratkaise(vastaus);
      else odottavat[n]?.hylkaa(vastaus);
    });
  }
  return { malli, vastaa };
}

async function avaa(
  luettu: TasmaysAineisto,
  { malli, lupa = true }: { malli: Lukumalli; lupa?: boolean },
) {
  const silta: TasmaysSilta = {
    valitseTiliote: vi.fn(async () => '/tmp/tiliote.pdf'),
    valitseKuittikansio: vi.fn(async () => '/tmp/kuitit'),
    // Kansio on mukana vasta sen valinnan jälkeen.
    lueAineisto: vi.fn(async (_t, kansio) =>
      kansio === null ? { ...luettu, kuitit: [], lukematta: [] } : luettu,
    ),
    esikatseleTiliote: vi.fn(async () => ({ lahde: 'pdf' as const })),
    lueTiedosto: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff])),
  };
  window.penni = silta as unknown as typeof window.penni;
  const ymparisto = {
    latausAsetukset: { selainValimuisti: true },
    onkoLupa: vi.fn(async () => lupa),
    annaLupa: vi.fn(async () => undefined),
  };
  const riippuvuudet = {
    malli: () => malli,
    ymparisto: () => ymparisto,
    pdfTeksti: vi.fn(async () => ''),
    rasteroiPdf: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
  };
  const r = await renderRoute('/tasmays', {
    seed: SEED,
    wrapper: (lapset) => (
      <KuitinLukuKonteksti.Provider value={riippuvuudet}>{lapset}</KuitinLukuKonteksti.Provider>
    ),
  });
  await r.user.click(await screen.findByRole('button', { name: 'Valitse tiliote' }));
  await r.user.click(screen.getByRole('button', { name: 'Valitse kuittikansio' }));
  const tyolista = await screen.findByLabelText('työlista');
  const ryhma = (otsikko: string) => within(tyolista).findByText(otsikko);
  /** Avaa kasassa olevan ryhmän otsikon vierestä. */
  const nayta = async (otsikko: string) => {
    const rivi = (await ryhma(otsikko)).parentElement as HTMLElement;
    await r.user.click(within(rivi).getByRole('button', { name: 'Näytä' }));
  };
  return { ...r, silta, ymparisto, riippuvuudet, tyolista, ryhma, nayta };
}

describe('Tiliotteen tuonti: kuvakuitit', () => {
  it('näyttää työlistan heti ja lukee kuvat yksi kerrallaan riveille', async () => {
    const { malli, vastaa } = luoMalli();
    const viestista = '/tmp/kuitit/viesti.eml/kuitti.jpg';
    const { silta, ryhma, client, user } = await avaa(aineisto('/tmp/kuitit/1.jpg', viestista), {
      malli,
    });
    expect(await ryhma('Kuitti puuttuu (2)')).toBeInTheDocument();
    expect(await ryhma('Lukematta jääneet kuitit (2)')).toBeInTheDocument();
    expect(await screen.findByText('Luetaan kuvia 1/2')).toBeInTheDocument();
    expect(silta.lueTiedosto).toHaveBeenCalledTimes(1);

    await vastaa(0, KAHVILA);
    expect(await ryhma('Kuitti puuttuu (1)')).toBeInTheDocument();
    expect(await ryhma('Valmiina kirjattavaksi (1)')).toBeInTheDocument();
    expect(await ryhma('Lukematta jääneet kuitit (1)')).toBeInTheDocument();
    expect(await screen.findByText('Luetaan kuvia 2/2')).toBeInTheDocument();
    expect(silta.lueTiedosto).toHaveBeenLastCalledWith(viestista);

    await vastaa(1, KIRJAKAUPPA);
    expect(await ryhma('Kuitti puuttuu (0)')).toBeInTheDocument();
    expect(screen.queryByText(/Luetaan kuvia/)).toBeNull();
    expect(screen.queryByText(/Lukematta jääneet/)).toBeNull();

    // Rivi ilman tiliä ei jää kasassa olevaan ryhmään, ja kuva liitetään luonnokseen.
    await user.click(screen.getByText('KIRJAKAUPPA LEHTI'));
    const tiedot = screen.getByLabelText('rivin tiedot');
    expect(within(tiedot).getByText('Kirjakauppa Lehti Oy')).toBeInTheDocument();
    await user.click(within(tiedot).getByRole('combobox', { name: 'Tili' }));
    await user.keyboard('7690{Enter}');
    await user.click(screen.getByRole('button', { name: 'Luo luonnokset (1)' }));
    expect(await ryhma('Luonnos tehty (1)')).toBeInTheDocument();
    const [tosite] = await client.listaaTositteet({ bucket: 'luonnos' });
    expect(await client.haeLiitteet(tosite?.id ?? 0)).toEqual([
      expect.objectContaining({ nimi: 'kuitti.jpg', tyyppi: 'image/jpeg' }),
    ]);
  });

  it('ei lataa mallia ilman lupaa: yksi rivi ja nappi, josta luku alkaa', async () => {
    const { malli, vastaa } = luoMalli();
    const { ryhma, user, ymparisto } = await avaa(aineisto('/tmp/kuitit/1.jpg'), {
      malli,
      lupa: false,
    });
    expect(await screen.findByText(LUPA)).toBeInTheDocument();
    expect(await ryhma('Lukematta jääneet kuitit (1)')).toBeInTheDocument();
    expect(malli.lataa).not.toHaveBeenCalled();
    expect(ymparisto.annaLupa).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Lataa ja lue' }));
    await vastaa(0, KAHVILA);
    expect(ymparisto.annaLupa).toHaveBeenCalledOnce();
    expect(await ryhma('Valmiina kirjattavaksi (1)')).toBeInTheDocument();
    expect(screen.queryByText(LUPA)).toBeNull();
  });

  it('kertoo yhdellä rivillä, jos laite ei pysty lukemaan kuvia, ja jättää tiedostot listalle', async () => {
    const { malli } = luoMalli({ saatavilla: vi.fn(async () => false) });
    const { silta, nayta } = await avaa(aineisto('/tmp/kuitit/1.jpg', '/tmp/kuitit/2.pdf'), {
      malli,
      lupa: false,
    });
    expect(
      await screen.findByText('Tämä laite ei pysty lukemaan kuvakuitteja automaattisesti.'),
    ).toBeInTheDocument();
    await nayta('Lukematta jääneet kuitit (2)');
    expect(screen.getByText(`1.jpg — ${EI_TEKSTIA}`)).toBeInTheDocument();
    expect(silta.lueTiedosto).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(LUPA)).toBeNull();
  });

  it('lukukelvoton kuva saa syyn, ja täsmäämätön siirtyy kuitteihin ilman tapahtumaa', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { malli, vastaa } = luoMalli();
    const { riippuvuudet, nayta, ryhma } = await avaa(
      aineisto('/tmp/kuitit/sumea.jpg', '/tmp/kuitit/skannaus.pdf'),
      { malli },
    );
    await vastaa(0, new Error('x'));
    await vastaa(1, litteraatti('Orpo Oy', '02.06.2026', '77,00'));
    expect(riippuvuudet.rasteroiPdf).toHaveBeenCalledOnce();
    await nayta('Lukematta jääneet kuitit (1)');
    expect(screen.getByText('sumea.jpg — Kuittia ei saatu luettua kuvasta.')).toBeInTheDocument();
    await nayta('Kuitit ilman tapahtumaa (1)');
    expect(screen.getByText('skannaus.pdf')).toBeInTheDocument();
    expect(await ryhma('Kuitti puuttuu (2)')).toBeInTheDocument();
  });

  it('säilyttää käyttäjän valinnat, jotka tehtiin luvun aikana', async () => {
    const { malli, vastaa } = luoMalli();
    const { ryhma, nayta, user } = await avaa(aineisto('/tmp/kuitit/1.jpg', '/tmp/kuitit/2.jpg'), {
      malli,
    });
    await user.click(await screen.findByText('KAHVILA AAMU'));
    const tiedot = screen.getByLabelText('rivin tiedot');
    await user.click(within(tiedot).getByRole('combobox', { name: 'Tili' }));
    await user.keyboard('7690{Enter}');
    await user.click(screen.getByRole('checkbox', { name: 'Valitse KAHVILA AAMU' }));
    // Toiselle riville oma tiedosto.
    await user.click(screen.getByText('KIRJAKAUPPA LEHTI'));
    await user.upload(
      within(tiedot).getByLabelText('Lisää liite'),
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1])], 'oma.pdf', {
        type: 'application/pdf',
      }),
    );
    expect(await ryhma('Kuitti puuttuu (1)')).toBeInTheDocument();

    await vastaa(0, KAHVILA);
    await vastaa(1, KIRJAKAUPPA);
    expect(await ryhma('Kuitit ilman tapahtumaa (1)')).toBeInTheDocument();
    expect(within(tiedot).getAllByText('oma.pdf').length).toBeGreaterThan(0);
    // Kuva on vain ehdolla: oman tiedoston viereen sitä ei liitetty.
    expect(within(tiedot).getByRole('button', { name: 'Liitä 2.jpg' })).toBeInTheDocument();
    await nayta('Valmiina kirjattavaksi (2)');
    await user.click(screen.getByText('KAHVILA AAMU'));
    expect(within(tiedot).getByText('1.jpg')).toBeInTheDocument();
    expect(within(tiedot).getByRole('combobox', { name: 'Tili' })).toHaveValue('7690 Ostot');
    expect(screen.getByRole('checkbox', { name: 'Valitse KAHVILA AAMU' })).not.toBeChecked();
  });

  it('ei koske riviin, jota kirjataan käsin: kuitti tarjotaan vasta palatessa', async () => {
    const { malli, vastaa } = luoMalli();
    const { user } = await avaa(aineisto('/tmp/kuitit/1.jpg'), { malli });
    await user.click(await screen.findByText('KAHVILA AAMU'));
    await user.click(screen.getByRole('button', { name: 'Kirjaa käsin' }));
    await vastaa(0, KAHVILA);
    const takaisin = await screen.findByRole('button', { name: 'Takaisin täsmäytykseen' });
    expect(screen.queryByText('1.jpg')).toBeNull();
    await user.click(takaisin);
    expect(await screen.findByText('Valmiina kirjattavaksi (1)')).toBeInTheDocument();
    expect(screen.getByText('1.jpg')).toBeInTheDocument();
  });

  it('pankkitilin vaihto rakentaa listan uudelleen ja säilyttää luetut kuvat', async () => {
    const { malli, vastaa } = luoMalli();
    const { ryhma, user } = await avaa(aineisto('/tmp/kuitit/1.jpg'), { malli });
    await vastaa(0, KAHVILA);
    expect(await ryhma('Valmiina kirjattavaksi (1)')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Pankkitili' }));
    await user.keyboard('1920{Enter}');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(await ryhma('Valmiina kirjattavaksi (1)')).toBeInTheDocument();
    expect(await ryhma('Kuitti puuttuu (1)')).toBeInTheDocument();
  });

  it('uusi kansion valinta peruu luvun, eikä myöhästynyt tulos koske uuteen listaan', async () => {
    const { malli, vastaa } = luoMalli();
    const { ryhma, user, silta } = await avaa(aineisto('/tmp/kuitit/1.jpg', '/tmp/kuitit/2.jpg'), {
      malli,
    });
    await waitFor(() => expect(malli.tulkitse).toHaveBeenCalledTimes(1));
    vi.mocked(silta.lueAineisto).mockResolvedValue(aineisto());
    await user.click(screen.getByRole('button', { name: 'Valitse kuittikansio' }));
    await waitFor(() => expect(screen.queryByText(/Luetaan kuvia/)).toBeNull());
    await vastaa(0, KAHVILA);
    expect(await ryhma('Kuitti puuttuu (2)')).toBeInTheDocument();
    expect(screen.queryByText(/Kuitit ilman tapahtumaa/)).toBeNull();
    expect(malli.tulkitse).toHaveBeenCalledTimes(1);
    expect(silta.lueTiedosto).toHaveBeenCalledTimes(1);
  });

  it('sivulta poistuminen lopettaa luvun', async () => {
    const { malli, vastaa } = luoMalli();
    const { silta, unmount } = await avaa(aineisto('/tmp/kuitit/1.jpg', '/tmp/kuitit/2.jpg'), {
      malli,
    });
    await waitFor(() => expect(malli.tulkitse).toHaveBeenCalledTimes(1));
    unmount();
    await vastaa(0, KAHVILA);
    expect(silta.lueTiedosto).toHaveBeenCalledTimes(1);
  });

  it('mallin latausvirhe pysäyttää luvun, kunnes käyttäjä yrittää uudelleen', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lataa = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('ei verkkoa'));
    const { malli, vastaa } = luoMalli({ lataa });
    const { ryhma, user } = await avaa(aineisto('/tmp/kuitit/1.jpg', '/tmp/kuitit/2.jpg'), {
      malli,
    });
    expect(await screen.findByText('Lukumallin lataus epäonnistui.')).toBeInTheDocument();
    expect(lataa).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Yritä uudelleen' }));
    await vastaa(0, KAHVILA);
    await vastaa(1, KIRJAKAUPPA);
    expect(await ryhma('Kuitti puuttuu (0)')).toBeInTheDocument();
  });
});
