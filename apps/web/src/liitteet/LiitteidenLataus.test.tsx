import { luoEml } from '@penni/sahkoposti/testi';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LIITE_MAX_TAVUT, LiitteidenLataus } from './LiitteidenLataus.js';

describe('LiitteidenLataus', () => {
  it('kutsuu onLataa valitulla tiedostolla', async () => {
    const onLataa = vi.fn().mockResolvedValue(undefined);
    render(<LiitteidenLataus onLataa={onLataa} />);
    const tiedosto = new File([new Uint8Array([1, 2, 3])], 'kuitti.pdf', {
      type: 'application/pdf',
    });
    await userEvent.upload(screen.getByLabelText(/lisää liite/i), tiedosto);
    await waitFor(() => expect(onLataa).toHaveBeenCalledOnce());
  });

  it('hylkää yli 10 Mt tiedoston eikä kutsu onLataa', async () => {
    const onLataa = vi.fn();
    render(<LiitteidenLataus onLataa={onLataa} />);
    const iso = new File([new Uint8Array(LIITE_MAX_TAVUT + 1)], 'iso.pdf', {
      type: 'application/pdf',
    });
    await userEvent.upload(screen.getByLabelText(/lisää liite/i), iso);
    expect(onLataa).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/10 Mt/i);
  });

  it('näyttää virheen kun onLataa hylkää eikä heitä käsittelemätöntä poikkeusta', async () => {
    const onLataa = vi.fn().mockRejectedValue(new Error('tallennus epäonnistui palvelimella'));
    render(<LiitteidenLataus onLataa={onLataa} />);
    const tiedosto = new File([new Uint8Array([1, 2, 3])], 'kuitti.pdf', {
      type: 'application/pdf',
    });
    await userEvent.upload(screen.getByLabelText(/lisää liite/i), tiedosto);
    expect(await screen.findByRole('alert')).toHaveTextContent('Liitteen tallennus epäonnistui.');
  });

  describe('sähköpostiviesti (.eml)', () => {
    const pdf = new TextEncoder().encode('%PDF-1.4 kuitti');
    const jpg = new Uint8Array(30_000).fill(7);
    jpg.set([0xff, 0xd8, 0xff]);
    // Selain antaa .eml-tiedostolle usein tyhjän tyypin.
    const eml = (viesti: Parameters<typeof luoEml>[0], nimi = 'viesti.eml') =>
      new File([new Uint8Array(luoEml(viesti))], nimi);

    it('antaa viestin liitteet yksitellen, PDF ensin', async () => {
      const onLataa = vi.fn().mockResolvedValue(undefined);
      render(<LiitteidenLataus onLataa={onLataa} />);
      await userEvent.upload(
        screen.getByLabelText('Lisää liite'),
        eml({
          liitteet: [
            { nimi: 'kuva.jpg', tyyppi: 'image/jpeg', data: jpg },
            { nimi: 'lasku.pdf', tyyppi: 'application/octet-stream', data: pdf },
          ],
        }),
      );
      await waitFor(() => expect(onLataa).toHaveBeenCalledTimes(2));
      expect(onLataa.mock.calls.map(([l]) => [l.nimi, l.tyyppi, l.data.length])).toEqual([
        ['lasku.pdf', 'application/pdf', pdf.length],
        ['kuva.jpg', 'image/jpeg', jpg.length],
      ]);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('neuvoo, kun viestissä ei ole liitettä', async () => {
      const onLataa = vi.fn();
      render(<LiitteidenLataus onLataa={onLataa} />);
      await userEvent.upload(screen.getByLabelText('Lisää liite'), eml({ html: '<p>Kiitos</p>' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Viestissä ei ole PDF- tai kuvaliitettä. Tulosta viesti PDF:ksi.',
      );
      expect(onLataa).not.toHaveBeenCalled();
    });
  });

  it('on tyylitelty pudotusalue: tiedostokenttä piilotettu, useampi tiedosto kerralla', async () => {
    const onLataa = vi.fn().mockResolvedValue(undefined);
    render(<LiitteidenLataus onLataa={onLataa} />);
    const kentta = screen.getByLabelText('Lisää liite');
    expect(kentta).toHaveClass('sr-only');
    expect(kentta).toHaveAttribute('multiple');
    await userEvent.upload(kentta, [
      new File([new Uint8Array([1])], 'a.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array([2])], 'b.png', { type: 'image/png' }),
    ]);
    // Tiedostot luetaan ja tallennetaan peräkkäin asynkronisesti: odotetaan molempia.
    await waitFor(() => expect(onLataa).toHaveBeenCalledTimes(2));
  });
});
