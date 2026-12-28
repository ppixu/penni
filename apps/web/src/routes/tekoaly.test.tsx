import { renderRoute } from '@/test/renderRoute';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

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
  it('kokoaa komennon avoimesta kirjasta, kansiosta ja valinnoista', async () => {
    asetaSilta(null, '/Users/a/Kuitit');
    const { user } = await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    await user.click(await within(sivu).findByRole('radio', { name: 'Claude Code' }));
    const alku = `claude mcp add --scope user penni -- ${PENNI} mcp --kirja '/Users/a/oma kirja.penni'`;
    expect(within(sivu).getByText(alku)).toBeInTheDocument();

    await user.click(within(sivu).getByRole('button', { name: 'Valitse kansio' }));
    expect(await within(sivu).findByText(`${alku} --kansio /Users/a/Kuitit`)).toBeInTheDocument();
    await user.click(within(sivu).getByLabelText('Näytä palkat ja yksityishenkilöt'));
    await user.click(within(sivu).getByLabelText('Vain luku'));
    const komento = `${alku} --vain-luku --palkat`;
    expect(within(sivu).getByText(komento)).toBeInTheDocument();

    await user.click(within(sivu).getByRole('button', { name: 'Kopioi komento' }));
    expect(await navigator.clipboard.readText()).toBe(komento);
  });

  it('palkat ovat oletuksena piilossa, ja sivu kertoo, että yhteissummat näkyvät', async () => {
    asetaSilta();
    await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    expect(
      await within(sivu).findByLabelText('Näytä palkat ja yksityishenkilöt'),
    ).not.toBeChecked();
    expect(sivu).toHaveTextContent('Palkkojen yhteissummat näkyvät silti raporteissa ja saldoissa');
    expect(sivu).not.toHaveTextContent('--palkat');
    expect(sivu).toHaveTextContent('Tekoälyn lukemat tiedot lähtevät sen palveluntarjoajalle');
  });

  it('selaimessa näytetään esimerkkipolut ja kerrotaan, että yhteys toimii Macissa', async () => {
    await renderRoute('/tekoaly', { seed: SEED });
    const sivu = await screen.findByLabelText('tekoäly');
    expect(await within(sivu).findByText(/"\/Users\/oma\/Documents\/Yritys\.penni"/)).toBeVisible();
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
