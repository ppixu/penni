import { renderWithProviders } from '@/test/renderWithProviders';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VieKirjanpito } from './VieKirjanpito';

const lataukset: { nimi: string; tyyppi: string; koko: number }[] = [];
vi.mock('@/lib/lataaTiedosto', () => ({
  lataaTiedosto: (tavut: Uint8Array, nimi: string, tyyppi: string) => {
    lataukset.push({ nimi, tyyppi, koko: tavut.length });
  },
}));

afterEach(() => {
  lataukset.length = 0;
});

describe('VieKirjanpito', () => {
  it('klikkaus käynnistää yhden zip-latauksen', async () => {
    const { user } = await renderWithProviders(<VieKirjanpito />, {
      seed: async (client) => {
        await client.paivitaAsetukset({ Nimi: 'Demo Oy' });
      },
    });
    await user.click(screen.getByRole('button', { name: 'Vie kirjanpito' }));
    await waitFor(() => expect(lataukset).toHaveLength(1));
    expect(lataukset[0]?.nimi).toMatch(/^Demo Oy-kirjanpito-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(lataukset[0]?.tyyppi).toBe('application/zip');
    expect(lataukset[0]?.koko).toBeGreaterThan(0);
    // Nappi vapautuu latauksen jälkeen.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Vie kirjanpito' })).toBeEnabled(),
    );
  });

  it('näyttää virheen, jos vienti epäonnistuu', async () => {
    const { user, client } = await renderWithProviders(<VieKirjanpito />);
    client.haeInit = () => Promise.reject(new Error('Tietokanta ei vastaa'));
    await user.click(screen.getByRole('button', { name: 'Vie kirjanpito' }));
    expect(await screen.findByText('Tietokanta ei vastaa')).toBeInTheDocument();
    expect(lataukset).toHaveLength(0);
  });

  it('työntekijöiden tiedot ovat mukana vain valittaessa; ilman työntekijöitä valintaa ei ole', async () => {
    const VALINTA = 'Sisällytä työntekijöiden henkilötunnukset ja tilinumerot';
    const { user, unmount } = await renderWithProviders(<VieKirjanpito />, {
      seed: async (client) => {
        await client.paivitaAsetukset({ PalkatTyontekijat: '[{"id":"t1"}]' });
      },
    });
    const valinta = await screen.findByRole('checkbox', { name: VALINTA });
    expect(valinta).not.toBeChecked();
    const vie = async (n: number) => {
      await user.click(screen.getByRole('button', { name: 'Vie kirjanpito' }));
      await waitFor(() => expect(lataukset).toHaveLength(n));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Vie kirjanpito' })).toBeEnabled(),
      );
    };
    await vie(1);
    await user.click(valinta);
    expect(screen.getByText(/Paketti ei ole salattu/)).toBeInTheDocument();
    await vie(2);
    expect(lataukset[1]?.koko).toBeGreaterThan(lataukset[0]?.koko ?? 0);
    unmount();

    await renderWithProviders(<VieKirjanpito />);
    await screen.findByRole('button', { name: 'Vie kirjanpito' });
    expect(screen.queryByRole('checkbox', { name: VALINTA })).not.toBeInTheDocument();
  });
});
