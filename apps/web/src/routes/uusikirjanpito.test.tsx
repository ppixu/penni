import type { KirjanpitoSyote } from '@/client/luoSiemen';
import { luoOpfsKirjanpito } from '@/client/makeClient';
import { kiinnitaPaiva } from '@/test/kiinnitaPaiva';
import { renderRoute } from '@/test/renderRoute';
import type { KpClient } from '@penni/asiakas';
import type { KirjatSilta } from '@penni/tuonti';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// jsdomissa OPFS-Workeria ei voi avata, joten luoOpfsKirjanpito (velhon "Luo kirjanpito") korvataan
// synkronisella muisticlientilla, joka siementää saman syötteen (uuden kirjanpidon nimi näkyviin).
vi.mock('@/client/makeClient', async (orig) => {
  const real = await orig<typeof import('@/client/makeClient')>();
  const { luoKirjanpidonSiemen } = await import('@/client/luoSiemen');
  return {
    ...real,
    luoOpfsKirjanpito: vi.fn(async (syote: KirjanpitoSyote) =>
      real.luoPaikallinenClient(luoKirjanpidonSiemen(syote)),
    ),
  };
});

const SEED = {
  tilit: [{ numero: 1910, tyyppi: 'ARP', nimi: { fi: 'Pankki' } }],
  tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
  asetukset: { Nimi: 'Vanha Oy', AlvVelvollinen: 'false' },
};

/** Täyttää vaiheet 1 ja 2; velho jää vaiheeseen 3 (tilikausi). */
async function taytaTilikauteen(user: UserEvent, nimi = 'Uusi Yritys Oy', muoto = 'oy') {
  await user.type(await screen.findByLabelText('Organisaation nimi'), nimi);
  await user.selectOptions(screen.getByLabelText('Yritysmuoto'), muoto);
  await user.click(screen.getByRole('button', { name: 'Seuraava' }));
  await user.click(screen.getByRole('button', { name: 'Seuraava' }));
}

const luonnos = (client: KpClient) =>
  client.luoTosite({ pvm: '2026-03-02', tyyppi: 100, sarja: '', tila: 50, viennit: [] });

beforeEach(() => {
  vi.mocked(luoOpfsKirjanpito).mockClear();
});
afterEach(() => {
  window.penni = undefined;
});

describe('Uusi kirjanpito -velho', () => {
  // Velho ehdottaa kuluvaa vuotta; testien päivämäärät lasketaan vuodesta 2026.
  kiinnitaPaiva('2026-06-15');

  it('estää etenemisen ennen nimeä, sitten luo kirjanpidon ja siirtyy kojelaudalle', async () => {
    const { user } = await renderRoute('/uusikirjanpito', { seed: SEED });

    // Step 1: name and business form required; no form is preselected.
    const seuraava = await screen.findByRole('button', { name: 'Seuraava' });
    expect(seuraava).toBeDisabled();
    await user.type(screen.getByLabelText('Organisaation nimi'), 'Uusi Yritys Oy');
    const muoto = screen.getByLabelText('Yritysmuoto');
    expect(muoto).toHaveDisplayValue('Valitse yritysmuoto');
    expect(within(muoto).getByRole('option', { name: 'Toiminimi' })).toBeInTheDocument();
    expect(seuraava).toBeDisabled();
    await user.selectOptions(muoto, 'oy');
    expect(seuraava).toBeEnabled();
    await user.click(seuraava);

    // Step 2: chart template (yritys preselected).
    await user.click(screen.getByRole('button', { name: 'Seuraava' }));

    // Step 3: fiscal year (defaults valid) -> finish.
    await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));

    // Lands on the dashboard, showing the new book's name (sidebar + topbar alaotsikko).
    expect(await screen.findByLabelText('kojelauta')).toBeInTheDocument();
    expect((await screen.findAllByText('Uusi Yritys Oy')).length).toBeGreaterThan(0);
  });

  it('estää virheellisen tilikauden (yli 18 kk)', async () => {
    const { user } = await renderRoute('/uusikirjanpito', { seed: SEED });
    await taytaTilikauteen(user);
    const loppuu = screen.getByLabelText('Tilikausi päättyy');
    await user.clear(loppuu);
    await user.type(loppuu, '2027-12-31'); // 24 months from 2026-01-01
    expect(screen.getByRole('button', { name: 'Luo kirjanpito' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/18 kuukautta/i);
  });

  it('ehdottaa kuluvaa kalenterivuotta tilikaudeksi', async () => {
    const { user } = await renderRoute('/uusikirjanpito', { seed: SEED });
    await taytaTilikauteen(user);
    expect(screen.getByLabelText('Tilikausi alkaa')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('Tilikausi päättyy')).toHaveValue('2026-12-31');
  });

  it('selaimessa kysyy vahvistuksen, kun nykyisessä kirjassa on tositteita (myös luonnos)', async () => {
    const { user } = await renderRoute('/uusikirjanpito', {
      seed: SEED,
      arrange: async (client) => {
        await luonnos(client);
      },
    });
    await taytaTilikauteen(user);
    await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));

    const varoitus = await screen.findByRole('alertdialog');
    expect(varoitus).toHaveTextContent(/Vanha Oy/);
    expect(varoitus).toHaveTextContent(/korvaa/);
    expect(luoOpfsKirjanpito).not.toHaveBeenCalled();

    // Peruutus palaa velhoon; mitään ei ole muuttunut.
    await user.click(within(varoitus).getByRole('button', { name: 'Peruuta' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(luoOpfsKirjanpito).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));
    await user.click(await screen.findByRole('button', { name: 'Korvaa nykyinen kirjanpito' }));
    expect(await screen.findByLabelText('kojelauta')).toBeInTheDocument();
    expect(luoOpfsKirjanpito).toHaveBeenCalledOnce();
  });

  it('ei korvaa kirjaa, jos sen tositteita ei saada tarkistettua', async () => {
    const { user, client } = await renderRoute('/uusikirjanpito', { seed: SEED });
    vi.spyOn(client, 'listaaTositteet').mockRejectedValue(new Error('Kanta ei vastaa'));
    await taytaTilikauteen(user);
    await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kanta ei vastaa');
    expect(luoOpfsKirjanpito).not.toHaveBeenCalled();
  });

  describe('työpöydällä', () => {
    function asetaSilta(luoKirja: KirjatSilta['luoKirja']) {
      const silta: KirjatSilta = {
        kirjat: async () => ({ nykyinen: null, viimeisimmat: [] }),
        vaihdaKirja: async () => undefined,
        valitseKirja: async () => undefined,
        poistaViimeisin: async () => undefined,
        luoKirja,
      };
      window.penni = silta as unknown as NonNullable<typeof window.penni>;
    }

    it('luo tiedoston sillan kautta, ei selaimen varastoon, eikä kysy korvaamista', async () => {
      const luoKirja = vi.fn(async () => undefined);
      asetaSilta(luoKirja);
      const { user } = await renderRoute('/uusikirjanpito', {
        seed: SEED,
        arrange: async (client) => {
          await luonnos(client);
        },
      });
      await taytaTilikauteen(user, 'Uusi Tmi', 'tmi');
      await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));
      const vuosi = new Date().getFullYear();
      await waitFor(() =>
        expect(luoKirja).toHaveBeenCalledWith({
          nimi: 'Uusi Tmi',
          muoto: 'tmi',
          alvVelvollinen: false,
          kausiAlkaa: `${vuosi}-01-01`,
          kausiLoppuu: `${vuosi}-12-31`,
        }),
      );
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(luoOpfsKirjanpito).not.toHaveBeenCalled();
      // Dialogin peruutus (lupaus ratkeaa ilman uutta sivua) jättää velhon ennalleen.
      expect(await screen.findByRole('button', { name: 'Luo kirjanpito' })).toBeEnabled();
      expect(screen.getByLabelText('Tilikausi alkaa')).toHaveValue(`${vuosi}-01-01`);
    });

    it('näyttää luonnin virheen ilman IPC-etuliitettä', async () => {
      asetaSilta(async () => {
        throw new Error(
          "Error invoking remote method 'kirjat:luo': Error: Kohteessa on jo kirja; valitse uusi tiedostonimi.",
        );
      });
      const { user } = await renderRoute('/uusikirjanpito', { seed: SEED });
      await taytaTilikauteen(user);
      await user.click(screen.getByRole('button', { name: 'Luo kirjanpito' }));
      const virhe = await screen.findByRole('alert');
      expect(virhe).toHaveTextContent(/^Kohteessa on jo kirja/);
      expect(screen.getByRole('button', { name: 'Luo kirjanpito' })).toBeEnabled();
    });
  });
});
