import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell.js';
import { TopBar } from './TopBar.js';

function renderShell(polku = '/', palkat = false) {
  const root = createRootRoute({
    component: () => (
      <AppShell kirjanpito="Testi Oy" palkat={palkat}>
        <main aria-label="sisalto">
          <TopBar otsikko="Otsikko" />
          sisältö
        </main>
      </AppShell>
    ),
  });
  const reitti = (path: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => null });
  const router = createRouter({
    routeTree: root.addChildren(
      [
        '/',
        '/tositteet',
        '/tositteet/uusi',
        '/tositteet/$id',
        '/myyntilaskut/$id',
        '/ostolaskut/uusi',
        '/toistot',
        '/tuotteet',
        '/vakioviitteet',
        '/kumppanit',
        '/tilinpaatos',
        '/tilikartta',
        '/tekoaly',
        '/tasmays',
        '/palkat',
        '/palkat/uusi',
        '/palkat/tyontekijat',
      ].map(reitti),
    ),
    history: createMemoryHistory({ initialEntries: [polku] }),
  });
  return render(<RouterProvider router={router} />);
}

describe('AppShell', () => {
  it('renders the brand, nav, and book footer', async () => {
    renderShell();
    expect(await screen.findByText('Penni')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /kojelauta/i })).toBeInTheDocument();
    expect(screen.getByText('Testi Oy')).toBeInTheDocument();
  });

  it.each(['/tositteet/uusi', '/tositteet/12'])(
    'Tositteet on aktiivinen osoitteessa %s',
    async (polku) => {
      renderShell(polku);
      expect(await screen.findByRole('link', { name: 'Tositteet' })).toHaveClass('font-semibold');
    },
  );

  it('valikossa on vain päivittäiset kohdat', async () => {
    renderShell();
    await screen.findByText('Penni');
    const valikko = within(document.getElementById('paavalikko') as HTMLElement);
    // jsdom ei piilota suljetun <details>-listan linkkejä, toisin kuin selain.
    const nakyvat = valikko.getAllByRole('link').filter((l) => !l.closest('details'));
    expect(nakyvat.map((l) => l.textContent)).toEqual([
      'Kojelauta',
      'Tarkistettavat',
      'Tositteet',
      'Laskut',
      'Raportit',
      'ALV',
      'Asetukset',
    ]);
  });

  it.each([
    ['/kumppanit', 'Laskut'],
    ['/tilinpaatos', 'Raportit'],
    ['/tilikartta', 'Asetukset'],
    ['/tekoaly', 'Asetukset'],
    ['/tasmays', 'Tarkistettavat'],
  ])('valikosta siirretty sivu %s näkyy kohdassa %s', async (polku, kohta) => {
    renderShell(polku);
    const linkki = await screen.findByRole('link', { name: kohta });
    expect(linkki).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { current: 'page' })).toHaveLength(1);
  });

  it('Lisää-painike tarjoaa kuitin ja laskun, ja valinta sulkee listan', async () => {
    const user = userEvent.setup();
    renderShell();
    const nappi = await screen.findByRole('button', { name: '+ Lisää' });
    await user.click(nappi);
    expect(nappi).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Lasku asiakkaalle' })).toHaveAttribute(
      'href',
      '/myyntilaskut/uusi',
    );
    // Tiliotteen tuonti lukee levyltä, joten selaimessa sitä ei tarjota.
    expect(screen.queryByRole('link', { name: 'Tiliote' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Kuitti tai tosite' }));
    expect(nappi).toHaveAttribute('aria-expanded', 'false');
  });

  it('näyttää Laskut heti Tositteiden jälkeen', async () => {
    renderShell();
    await screen.findByText('Penni');
    const nimet = screen.getAllByRole('link').map((l) => l.textContent);
    expect(nimet[nimet.indexOf('Tositteet') + 1]).toBe('Laskut');
    expect(screen.getByRole('link', { name: 'Laskut' })).toHaveAttribute('href', '/myyntilaskut');
  });

  it.each([
    '/myyntilaskut/3',
    '/ostolaskut/uusi',
    '/toistot',
    '/tuotteet',
    '/vakioviitteet',
    '/tositteet?laji=tulot',
    '/tositteet?laji=menot',
  ])('Laskut on aktiivinen osoitteessa %s', async (polku) => {
    renderShell(polku);
    const laskut = await screen.findByRole('link', { name: 'Laskut' });
    expect(laskut).toHaveClass('font-semibold');
    expect(laskut).toHaveAttribute('aria-current', 'page');
    const tositteet = screen.getByRole('link', { name: 'Tositteet' });
    expect(tositteet).not.toHaveClass('font-semibold');
    expect(tositteet).not.toHaveAttribute('aria-current');
  });

  it('rajaamattomassa tositelistassa aktiivinen on Tositteet, ei Laskut', async () => {
    renderShell('/tositteet');
    expect(await screen.findByRole('link', { name: 'Tositteet' })).toHaveClass('font-semibold');
    expect(screen.getByRole('link', { name: 'Laskut' })).not.toHaveClass('font-semibold');
  });

  it('Palkat näkyy vain, kun palkanmaksu on käytössä, ja on aktiivinen palkkasivuilla', async () => {
    const { unmount } = renderShell();
    await screen.findByText('Penni');
    expect(screen.queryByRole('link', { name: 'Palkat' })).not.toBeInTheDocument();
    unmount();
    for (const polku of ['/palkat', '/palkat/uusi', '/palkat/tyontekijat']) {
      const { unmount: sulje } = renderShell(polku, true);
      const palkat = await screen.findByRole('link', { name: 'Palkat' });
      expect(palkat).toHaveAttribute('href', '/palkat');
      expect(palkat).toHaveClass('font-semibold');
      expect(palkat).toHaveAttribute('aria-current', 'page');
      sulje();
    }
  });

  it('lets content flow over several pages in print', async () => {
    renderShell();
    // renderShell's child <main aria-label="sisalto"> sits inside AppShell's own <main>.
    const sisalto = await screen.findByLabelText('sisalto');
    const main = sisalto.parentElement as HTMLElement;
    expect(main.tagName).toBe('MAIN');
    expect(main).toHaveClass('print:overflow-visible');
    expect(main.parentElement).toHaveClass('print:block', 'print:h-auto');
  });
});

describe('AppShell puhelimen levyisenä', () => {
  // jsdom ei laske tyylejä, joten näkyvyys luetaan luokasta: piilossa vain puhelimella.
  const palkki = () => document.getElementById('paavalikko') as HTMLElement;
  const kiinni = () => expect(palkki()).toHaveClass('puhelin:hidden');
  const sisalto = () => screen.getByLabelText('sisalto').parentElement as HTMLElement;

  async function avaa() {
    const user = userEvent.setup();
    renderShell('/tositteet/12');
    const nappi = await screen.findByRole('button', { name: 'Avaa valikko' });
    kiinni();
    expect(nappi).toHaveAttribute('aria-expanded', 'false');
    await user.click(nappi);
    expect(palkki()).not.toHaveClass('puhelin:hidden');
    expect(nappi).toHaveAttribute('aria-expanded', 'true');
    return { user, nappi };
  }

  it('valikkonappi avaa palkin: kohdistus siirtyy siihen ja sisältö on poissa käytöstä', async () => {
    await avaa();
    expect(screen.getByRole('button', { name: 'Sulje valikko' })).toHaveFocus();
    expect(sisalto()).toHaveAttribute('inert');
  });

  it('Escape sulkee ja palauttaa kohdistuksen valikkonappiin', async () => {
    const { user, nappi } = await avaa();
    await user.keyboard('{Escape}');
    kiinni();
    expect(nappi).toHaveFocus();
    expect(sisalto()).not.toHaveAttribute('inert');
  });

  it('napautus palkin ulkopuolelle sulkee', async () => {
    const { user, nappi } = await avaa();
    await user.click(screen.getByTestId('valikon-tausta'));
    kiinni();
    expect(nappi).toHaveFocus();
    expect(screen.queryByTestId('valikon-tausta')).not.toBeInTheDocument();
  });

  it('siirtyminen sulkee, myös nykyisen sivun linkistä', async () => {
    const { user, nappi } = await avaa();
    await user.click(screen.getByRole('link', { name: 'Tositteet' }));
    await waitFor(kiinni);
    await user.click(nappi);
    expect(palkki()).not.toHaveClass('puhelin:hidden');
    await user.click(screen.getByRole('link', { name: 'Tositteet' }));
    kiinni();
  });

  it('selaushistoriassa palaaminen sulkee', async () => {
    const { user, nappi } = await avaa();
    await user.click(screen.getByRole('link', { name: 'Kojelauta' }));
    await waitFor(kiinni);
    await user.click(nappi);
    await user.click(screen.getByRole('button', { name: 'Takaisin' }));
    await waitFor(kiinni);
  });
});
