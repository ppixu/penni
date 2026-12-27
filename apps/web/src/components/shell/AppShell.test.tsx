import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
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

  it('highlights Uusi tosite, not Tositteet, on the new-voucher form', async () => {
    renderShell('/tositteet/uusi');
    const uusi = await screen.findByRole('link', { name: 'Uusi tosite' });
    expect(uusi).toHaveAttribute('href', '/tositteet/uusi');
    expect(uusi).toHaveClass('font-semibold');
    expect(screen.getByRole('link', { name: 'Tositteet' })).not.toHaveClass('font-semibold');
  });

  it('keeps Tositteet highlighted on an opened voucher', async () => {
    renderShell('/tositteet/12');
    expect(await screen.findByRole('link', { name: 'Tositteet' })).toHaveClass('font-semibold');
    expect(screen.getByRole('link', { name: 'Uusi tosite' })).not.toHaveClass('font-semibold');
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
