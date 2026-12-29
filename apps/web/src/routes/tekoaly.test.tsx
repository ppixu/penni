import { renderRoute } from '@/test/renderRoute';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SEED = { asetukset: { Nimi: 'Demo Oy' } };
const PENNI = '/Applications/Penni.app/Contents/MacOS/Penni';

function asetaSilta(este: 'appstore' | 'sijainti' | null = null, valittu: string | null = null) {
  window.penni = {
    tekoalyTiedot: async () => ({ komento: [PENNI], kirja: '/Users/a/oma kirja.penni', este }),
    valitseTekoalynKansio: async () => valittu,
  } as unknown as typeof window.penni;
}

afterEach(() => {
  window.penni = undefined;
});

describe('Tekoäly-sivu', () => {
  it('kokoaa pyynnön ja MCP-komennon kirjasta, kansiosta ja valinnoista', async () => {
    asetaSilta(null, '/Users/a/Kuitit');
    const { user } = await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    await user.click(await within(sivu).findByRole('radio', { name: 'Claude Code tai Codex' }));
    const alku = `claude mcp add --scope user penni -- ${PENNI} mcp --kirja '/Users/a/oma kirja.penni'`;
    const mcp = within(sivu).getByText(alku);
    expect(mcp).not.toBeVisible();
    const pyynto = async () => {
      await user.click(within(sivu).getByRole('button', { name: 'Kopioi pyyntö' }));
      return navigator.clipboard.readText();
    };
    expect(await pyynto()).toBe(
      [
        'Käytä Penni-kirjanpitoani komentoriviltä.',
        '',
        `Lue ensin ohje: ${PENNI} ohje`,
        "Lisää jokaiseen komentoon: --kirja '/Users/a/oma kirja.penni'",
        '',
        'Tee vain luonnoksia. Minä tarkistan ja kirjaan ne Pennissä.',
        'Kysy, jos jokin on epäselvää.',
      ].join('\n'),
    );

    await user.click(within(sivu).getByRole('button', { name: 'Valitse kansio' }));
    expect(await within(sivu).findByText(`${alku} --kansio /Users/a/Kuitit`)).toBeInTheDocument();
    expect(await pyynto()).toContain('Tiliotteet ja kuitit ovat kansiossa: /Users/a/Kuitit\n');

    await user.click(
      within(sivu).getByText('Oikeudet: tekee luonnoksia, palkat ja nimet piilossa'),
    );
    await user.click(within(sivu).getByLabelText('Näytä palkat ja yksityishenkilöt'));
    await user.click(within(sivu).getByLabelText('Vain luku'));
    expect(within(sivu).getByText('Oikeudet: vain luku, palkat ja nimet näkyvät')).toBeVisible();
    const komento = `${alku} --vain-luku --palkat`;
    await user.click(within(sivu).getByText('Yhdistä pysyvästi (MCP)'));
    expect(within(sivu).getByText(komento)).toBeVisible();
    const vainLuku = await pyynto();
    expect(vainLuku).toContain("--kirja '/Users/a/oma kirja.penni' --palkat\n");
    expect(vainLuku).toContain('Vain lue: älä tee luonnoksia');
    expect(vainLuku).not.toContain('Kuitit');
    expect(sivu).toHaveTextContent('Tässä vain luku on pyyntö tekoälylle.');
  });

  it('palkat ovat oletuksena piilossa, ja sivu kertoo, että yhteissummat näkyvät', async () => {
    asetaSilta();
    await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    expect(
      await within(sivu).findByLabelText('Näytä palkat ja yksityishenkilöt'),
    ).not.toBeChecked();
    expect(sivu).toHaveTextContent('Palkkojen yhteissummat näkyvät aina');
    expect(sivu).not.toHaveTextContent('--palkat');
    expect(sivu).toHaveTextContent('Tekoälyn lukemat tiedot lähtevät sen palveluntarjoajalle');
  });

  it('selaimessa näytetään esimerkkipolut ja kerrotaan, että yhteys toimii Macissa', async () => {
    const { user } = await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    expect(
      await within(sivu).findByRole('button', { name: 'Lisää Claude Desktopiin' }),
    ).toBeDisabled();
    expect(sivu).toHaveTextContent('Nappi toimii Pennin Mac-sovelluksessa.');
    const esimerkki = within(sivu).getByText(/"\/Users\/oma\/Documents\/Yritys\.penni"/);
    expect(esimerkki).not.toBeVisible();
    await user.click(within(sivu).getByText('Lisää käsin'));
    expect(esimerkki).toBeVisible();
    expect(sivu).toHaveTextContent('Yhteys toimii Pennin Mac-sovelluksessa');
    expect(within(sivu).queryByRole('button', { name: /kansio/i })).not.toBeInTheDocument();
  });

  it.each([
    ['appstore', 'App Storen Penni'],
    ['sijainti', 'Ohjelmat-kansioon'],
  ] as const)('este %s: syy näkyy eikä komentoa anneta', async (este, teksti) => {
    asetaSilta(este);
    await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    expect(await within(sivu).findByText(new RegExp(teksti))).toBeInTheDocument();
    expect(within(sivu).queryByRole('radiogroup')).not.toBeInTheDocument();
  });
});

describe('Lisää Claude Desktopiin', () => {
  const ONNISTUI = 'Lisätty. Lopeta Claude (⌘Q) ja avaa se uudelleen.';

  async function avaa(yhdistaClaude?: () => Promise<string>) {
    asetaSilta(null, '/Users/a/Kuitit');
    Object.assign(window.penni ?? {}, yhdistaClaude && { yhdistaClaude });
    const { user } = await renderRoute('/tekoaly', { seed: SEED });
    const sivu = within(await screen.findByLabelText('tekoäly'));
    await sivu.findByRole('heading', { name: 'Yhdistä' });
    const nappi = () => sivu.queryByRole('button', { name: 'Lisää Claude Desktopiin' });
    const ohje = () => sivu.getByText(/Developer → Edit Config/);
    return { user, sivu, nappi, ohje };
  }

  it('lähettää vain valinnat, ja muutettu valinta poistaa onnistumisviestin', async () => {
    const yhdista = vi.fn(async () => 'lisatty');
    const { user, sivu, nappi, ohje } = await avaa(yhdista);
    expect(ohje()).not.toBeVisible();
    await user.click(nappi() as HTMLElement);
    expect(await sivu.findByText(ONNISTUI)).toBeVisible();
    expect(yhdista).toHaveBeenLastCalledWith({ kansio: null, vainLuku: false, palkat: false });
    expect(nappi()).toBeNull();

    await user.click(sivu.getByRole('button', { name: 'Valitse kansio' }));
    await waitFor(() => expect(nappi()).toBeEnabled());
    expect(sivu.queryByText(ONNISTUI)).toBeNull();
    await user.click(nappi() as HTMLElement);
    expect(await sivu.findByText(ONNISTUI)).toBeVisible();
    expect(yhdista).toHaveBeenLastCalledWith({
      kansio: '/Users/a/Kuitit',
      vainLuku: false,
      palkat: false,
    });

    for (const valinta of ['Näytä palkat ja yksityishenkilöt', 'Vain luku']) {
      await user.click(sivu.getByLabelText(valinta));
      expect(sivu.queryByText(ONNISTUI)).toBeNull();
      await user.click(nappi() as HTMLElement);
      expect(await sivu.findByText(ONNISTUI)).toBeVisible();
    }
  });

  it('nappi on pois käytöstä, kun vahvistus on auki; peruutus ei näytä viestiä', async () => {
    let vastaa: (tulos: string) => void = () => {};
    const { user, sivu, nappi } = await avaa(
      () =>
        new Promise((r) => {
          vastaa = r;
        }),
    );
    await user.click(nappi() as HTMLElement);
    expect(nappi()).toBeDisabled();
    vastaa('peruttu');
    await waitFor(() => expect(nappi()).toBeEnabled());
    expect(sivu.queryByText(ONNISTUI)).toBeNull();
  });

  it('eiClaudea neuvoo asentamaan Clauden, eikä avaa ohjetta', async () => {
    const { user, sivu, nappi, ohje } = await avaa(async () => 'eiClaudea');
    await user.click(nappi() as HTMLElement);
    expect(await sivu.findByText(/^Claude Desktopia ei löytynyt\. Asenna se/)).toBeVisible();
    expect(nappi()).toBeEnabled();
    expect(ohje()).not.toBeVisible();
  });

  it('lukukelvoton avaa käsin lisäämisen ohjeen', async () => {
    const { user, sivu, nappi, ohje } = await avaa(async () => 'lukukelvoton');
    await user.click(nappi() as HTMLElement);
    expect(await sivu.findByText(/Penni ei muuttanut sitä/)).toBeVisible();
    expect(ohje()).toBeVisible();
  });

  it('virhe näytetään ilman IPC-etuliitettä', async () => {
    const { user, sivu, nappi, ohje } = await avaa(async () => {
      throw new Error(
        "Error invoking remote method 'tekoaly:yhdistaClaude': Error: Valitse kuittikansio uudelleen.",
      );
    });
    await user.click(nappi() as HTMLElement);
    expect(
      await sivu.findByText('Lisääminen ei onnistunut. Valitse kuittikansio uudelleen.'),
    ).toBeVisible();
    expect(ohje()).toBeVisible();
  });

  it('vanha työpöytäversio: ohje näkyy suoraan ilman nappia', async () => {
    const { nappi, ohje } = await avaa();
    expect(nappi()).toBeNull();
    expect(ohje()).toBeVisible();
  });
});
