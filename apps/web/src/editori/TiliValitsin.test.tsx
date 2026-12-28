import { TiliValintaKonteksti } from '@/tilikartta/TiliValinta';
import { TositeTyyppi, lataaKartta } from '@penni/engine';
import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TiliValitsin } from './TiliValitsin.js';
import { tilienEtusija } from './tilienEtusija.js';

const CHART = lataaKartta([
  { numero: 7800, tyyppi: 'D', nimi: { fi: 'Toimistotarvikkeet' } },
  { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
  { numero: 1, tyyppi: 'H1', nimi: { fi: 'VASTAAVAA' } }, // heading: must NOT be selectable
]);

describe('TiliValitsin', () => {
  it('filters by name and selects the top match on Enter', async () => {
    const user = userEvent.setup();
    const onValitse = vi.fn();
    render(<TiliValitsin tilit={CHART} ariaLabel="Tili, rivi 1" onValitse={onValitse} />);
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    await user.click(input);
    await user.type(input, 'pank'); // filter by NAME
    expect(screen.getByText(/Pankkitili/)).toBeVisible();
    expect(screen.queryByText(/Toimistotarvikkeet/)).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onValitse).toHaveBeenCalledWith(1900);
  });

  it('filters by account number too', async () => {
    const user = userEvent.setup();
    const onValitse = vi.fn();
    render(<TiliValitsin tilit={CHART} ariaLabel="Tili, rivi 1" onValitse={onValitse} />);
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    await user.click(input);
    await user.type(input, '7800'); // filter by NUMBER
    expect(screen.getByText(/Toimistotarvikkeet/)).toBeVisible();
    await user.keyboard('{Enter}');
    expect(onValitse).toHaveBeenCalledWith(7800);
  });

  it('hiiriklikkaus listan riviin valitsee sen (regressio: onBlur ei saa sulkea listaa ennen klikkausta)', async () => {
    const user = userEvent.setup();
    const onValitse = vi.fn();
    render(<TiliValitsin tilit={CHART} ariaLabel="Tili, rivi 1" onValitse={onValitse} />);
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    await user.click(input);
    await user.click(screen.getByText(/Pankkitili/));
    expect(onValitse).toHaveBeenCalledWith(1900);
  });

  it('never offers heading accounts', async () => {
    const user = userEvent.setup();
    render(<TiliValitsin tilit={CHART} ariaLabel="Tili, rivi 1" onValitse={() => {}} />);
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    await user.click(input);
    await user.type(input, 'VASTAAVAA');
    expect(screen.queryByText('VASTAAVAA')).not.toBeInTheDocument();
  });
  it('fokusoitaessa kirjoitus korvaa valitun tilin (ei jatka sen nimeä)', async () => {
    const user = userEvent.setup();
    const onValitse = vi.fn();
    render(
      <TiliValitsin tilit={CHART} arvo={7800} ariaLabel="Tili, rivi 1" onValitse={onValitse} />,
    );
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    expect(input).toHaveValue('7800 Toimistotarvikkeet');
    await user.click(input);
    await user.keyboard('1900{Enter}');
    expect(onValitse).toHaveBeenCalledWith(1900);
  });

  it('seuraa ulkoa vaihtuvaa arvoa ilman remountia ja palauttaa keskeneräisen haun blurissa', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TiliValitsin tilit={CHART} arvo={7800} ariaLabel="Tili, rivi 1" onValitse={() => {}} />,
    );
    const input = screen.getByRole('combobox', { name: 'Tili, rivi 1' });
    rerender(
      <TiliValitsin tilit={CHART} arvo={1900} ariaLabel="Tili, rivi 1" onValitse={() => {}} />,
    );
    expect(screen.getByRole('combobox', { name: 'Tili, rivi 1' })).toBe(input);
    expect(input).toHaveValue('1900 Pankkitili');
    await user.click(input);
    await user.keyboard('toim');
    await user.tab();
    expect(input).toHaveValue('1900 Pankkitili');
  });

  it('piilotettu tili ei näy listalla, ellei se ole jo valittuna', async () => {
    const user = userEvent.setup();
    const piilotetut = new Set([7800]);
    const { unmount } = render(
      <TiliValitsin tilit={CHART} piilotetut={piilotetut} ariaLabel="Tili" onValitse={vi.fn()} />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Tili' }));
    expect(screen.getByText(/Pankkitili/)).toBeVisible();
    expect(screen.queryByText(/Toimistotarvikkeet/)).not.toBeInTheDocument();
    unmount();

    render(
      <TiliValitsin
        tilit={CHART}
        piilotetut={piilotetut}
        arvo={7800}
        ariaLabel="Tili"
        onValitse={vi.fn()}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Tili' });
    expect(input).toHaveValue('7800 Toimistotarvikkeet');
    await user.click(input);
    expect(screen.getByRole('option', { name: /Toimistotarvikkeet/ })).toBeInTheDocument();
  });

  describe('Tab hyväksyy kirjoitetun haun osuman', () => {
    /** Kaksi valitsinta peräkkäin (kuten palkka-asetuksissa), arvo päivittyy vanhemmassa. */
    function Kaksi({
      onValitse,
      onAcceptDone,
      alku,
    }: { onValitse: (n: number) => void; onAcceptDone?: () => void; alku?: number }) {
      const [arvo, setArvo] = useState(alku);
      const [toinen, setToinen] = useState<number | undefined>(undefined);
      return (
        <>
          <button type="button">Ennen</button>
          <TiliValitsin
            tilit={CHART}
            arvo={arvo}
            ariaLabel="Eka"
            onValitse={(n) => {
              setArvo(n);
              onValitse(n);
            }}
            {...(onAcceptDone ? { onAcceptDone } : {})}
          />
          <TiliValitsin tilit={CHART} arvo={toinen} ariaLabel="Toka" onValitse={setToinen} />
        </>
      );
    }
    const kentta = (name: string) => screen.getByRole('combobox', { name });

    it('valitsee korostetun tilin ja fokus siirtyy seuraavaan kenttään', async () => {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      const onAcceptDone = vi.fn();
      render(<Kaksi onValitse={onValitse} onAcceptDone={onAcceptDone} />);
      await user.click(kentta('Eka'));
      await user.keyboard('toim');
      await user.tab();
      expect(onValitse).toHaveBeenCalledTimes(1);
      expect(onValitse).toHaveBeenCalledWith(7800);
      expect(onAcceptDone).not.toHaveBeenCalled();
      expect(kentta('Eka')).toHaveValue('7800 Toimistotarvikkeet');
      expect(kentta('Toka')).toHaveFocus();
      expect(kentta('Toka')).toHaveValue('');
    });

    it('Shift+Tab valitsee ja siirtyy taaksepäin', async () => {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      render(<Kaksi onValitse={onValitse} alku={7800} />);
      await user.click(kentta('Eka'));
      await user.keyboard('pank');
      await user.tab({ shift: true });
      expect(onValitse).toHaveBeenCalledWith(1900);
      expect(kentta('Eka')).toHaveValue('1900 Pankkitili');
      expect(screen.getByRole('button', { name: 'Ennen' })).toHaveFocus();
    });

    it('valitsee nuolella korostetun osuman', async () => {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      render(<Kaksi onValitse={onValitse} />);
      await user.click(kentta('Eka'));
      await user.keyboard('00'); // osuu molempiin
      const toinen = screen.getAllByRole('option')[1]?.textContent;
      await user.keyboard('{ArrowDown}');
      await user.tab();
      expect(toinen).toContain(String(onValitse.mock.calls[0]?.[0]));
    });

    it('ilman hakua, ilman osumaa ja Escapen jälkeen mikään ei muutu', async () => {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      render(<Kaksi onValitse={onValitse} alku={7800} />);
      await user.click(kentta('Eka'));
      await user.keyboard('{ArrowDown}');
      await user.tab();
      await user.click(kentta('Eka'));
      await user.keyboard('zzz');
      await user.tab();
      await user.click(kentta('Eka'));
      await user.keyboard('pank{Escape}');
      expect(kentta('Eka')).toHaveValue('7800 Toimistotarvikkeet');
      await user.tab();
      expect(onValitse).not.toHaveBeenCalled();
      expect(kentta('Eka')).toHaveValue('7800 Toimistotarvikkeet');
    });
  });

  it('lista sijoitetaan näytön mukaan: kapean paneelin lista ulottuu vasemmalle', async () => {
    const user = userEvent.setup();
    render(<TiliValitsin tilit={CHART} ariaLabel="Tili" onValitse={() => {}} />);
    let left = 700;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(left, 100, 284, 20),
    );
    await user.click(screen.getByRole('combobox', { name: 'Tili' }));
    // jsdomin ikkuna on 1024 px leveä: 700 + 340 ei mahdu, joten oikeat reunat kohdakkain.
    const lista = screen.getByRole('listbox');
    expect(lista).toHaveClass('fixed');
    expect(lista).toHaveStyle({ left: '644px', width: '340px', top: '124px' });
    // Lista seuraa kenttää, kun sivu vierii.
    left = 100;
    fireEvent.scroll(document);
    expect(lista).toHaveStyle({ left: '100px' });
  });

  it('paikkateksti näkyy tyhjässä kentässä vain pyydettäessä', () => {
    const { rerender } = render(
      <TiliValitsin tilit={CHART} ariaLabel="Tili" onValitse={vi.fn()} />,
    );
    expect(screen.getByRole('combobox', { name: 'Tili' })).not.toHaveAttribute('placeholder');
    rerender(
      <TiliValitsin tilit={CHART} ariaLabel="Tili" onValitse={vi.fn()} paikkateksti="Hae tili…" />,
    );
    expect(screen.getByPlaceholderText('Hae tili…')).toBeInTheDocument();
  });

  describe('haun järjestys', () => {
    const KARTTA = lataaKartta([
      { numero: 1120, tyyppi: 'APM', nimi: { fi: 'Toimisto- ja asuinrakennukset' } },
      { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Toimistopalvelujen myynti' } },
      { numero: 8000, tyyppi: 'D', nimi: { fi: 'Kirjanpito- ja tilitoimistopalvelut' } },
      { numero: 8060, tyyppi: 'D', nimi: { fi: 'Toimistotarvikkeet' } },
      { numero: 81120, tyyppi: 'D', nimi: { fi: 'Muut kulut' } },
    ]);
    async function hae(haku: string, tyyppi: number, kaytetyt: number[] = []) {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      const kaytto = new Map(kaytetyt.map((n) => [n, { viimeksi: '2026-09-01', maara: 1 }]));
      render(
        <TiliValintaKonteksti.Provider value={{ suosikit: new Set(), kaytto }}>
          <TiliValitsin
            tilit={KARTTA}
            ariaLabel="Tili"
            onValitse={onValitse}
            etusija={tilienEtusija(tyyppi, false)}
          />
        </TiliValintaKonteksti.Provider>,
      );
      await user.click(screen.getByRole('combobox', { name: 'Tili' }));
      await user.keyboard(haku);
      const numerot = screen
        .getAllByRole('option')
        .map((o) => Number.parseInt(o.textContent ?? ''));
      await user.keyboard('{Enter}');
      return { numerot, valittu: onValitse.mock.calls[0]?.[0] };
    }

    it('Meno: Enter valitsee kulutilin, ja muutkin osumat näkyvät', async () => {
      expect(await hae('toimisto', TositeTyyppi.MENO)).toEqual({
        numerot: [8060, 8000, 1120, 3000],
        valittu: 8060,
      });
    });

    it('Tulo: Enter valitsee tulotilin', async () => {
      expect((await hae('toimisto', TositeTyyppi.TULO)).valittu).toBe(3000);
    });

    it('tarkka tilinumero voittaa etusijan ja käytetyt tilit', async () => {
      expect(await hae('1120', TositeTyyppi.MENO, [81120])).toEqual({
        numerot: [1120, 81120],
        valittu: 1120,
      });
    });

    it('aiemmin käytetty tili tulee ennen käyttämätöntä kulutiliä', async () => {
      expect((await hae('toimisto', TositeTyyppi.MENO, [8000])).numerot[0]).toBe(8000);
    });

    it('haun muuttuessa ja tyhjentyessä järjestys ja korostus seuraavat', async () => {
      const user = userEvent.setup();
      render(
        <TiliValitsin
          tilit={KARTTA}
          ariaLabel="Tili"
          onValitse={vi.fn()}
          etusija={tilienEtusija(TositeTyyppi.MENO, false)}
        />,
      );
      const tilit = () =>
        screen.getAllByRole('option').map((o) => Number.parseInt(o.textContent ?? ''));
      const korostettu = () => screen.getByRole('option', { selected: true }).textContent;
      await user.click(screen.getByRole('combobox', { name: 'Tili' }));
      await user.keyboard('toimisto');
      expect(korostettu()).toContain('8060');
      await user.keyboard('p');
      expect(tilit()).toEqual([8000, 3000]);
      expect(korostettu()).toContain('8000');
      await user.keyboard('{Backspace>9/}');
      expect(tilit()).toEqual([1120, 3000, 8000, 8060, 81120]);
    });
  });

  describe('välilehdet: suosikit, viimeksi käytetyt, kaikki', () => {
    const KARTTA = lataaKartta([
      { numero: 7800, tyyppi: 'D', nimi: { fi: 'Toimistotarvikkeet' } },
      { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
      { numero: 4000, tyyppi: 'D', nimi: { fi: 'Ostot' } },
    ]);
    const valinta = {
      suosikit: new Set([7800]),
      kaytto: new Map([[1900, { viimeksi: '2026-09-01', maara: 3 }]]),
    };
    const avaa = async () => {
      const user = userEvent.setup();
      const onValitse = vi.fn();
      render(
        <TiliValintaKonteksti.Provider value={valinta}>
          <TiliValitsin tilit={KARTTA} ariaLabel="Tili, rivi 1" onValitse={onValitse} />
        </TiliValintaKonteksti.Provider>,
      );
      await user.click(screen.getByRole('combobox', { name: 'Tili, rivi 1' }));
      return { user, onValitse };
    };
    const tilit = () => screen.getAllByRole('option').map((o) => o.textContent);

    it('avautuu suosikkeihin ja vaihtaa välilehteä klikkaamalla', async () => {
      const { user } = await avaa();
      expect(screen.getByRole('tab', { name: 'Suosikit' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(tilit()).toEqual(['7800Toimistotarvikkeet']);

      await user.click(screen.getByRole('tab', { name: 'Viimeksi käytetyt' }));
      expect(tilit()).toEqual(['1900Pankkitili']);
      // Fokus pysyy kentässä, joten näppäimistöllä voi jatkaa.
      expect(screen.getByRole('combobox', { name: 'Tili, rivi 1' })).toHaveFocus();

      await user.click(screen.getByRole('tab', { name: 'Kaikki' }));
      expect(tilit()).toEqual(['1900Pankkitili', '4000Ostot', '7800Toimistotarvikkeet']);
    });

    it('kirjoitettu haku etsii kaikista tileistä numerolla ja nimellä', async () => {
      const { user, onValitse } = await avaa();
      await user.keyboard('ost');
      expect(tilit()).toEqual(['4000Ostot']);
      await user.keyboard('{Enter}');
      expect(onValitse).toHaveBeenCalledWith(4000);
    });

    it('etusija järjestää suosikit, viimeksi käytetyt ja haun, ei kaikkia', async () => {
      const user = userEvent.setup();
      const kaikki = {
        suosikit: new Set([1900, 4000, 7800]),
        kaytto: new Map([
          [1900, { viimeksi: '2026-09-02', maara: 1 }],
          [7800, { viimeksi: '2026-09-01', maara: 1 }],
        ]),
      };
      render(
        <TiliValintaKonteksti.Provider value={kaikki}>
          <TiliValitsin
            tilit={KARTTA}
            ariaLabel="Tili, rivi 1"
            onValitse={vi.fn()}
            etusija={(t) => t.numero >= 4000}
          />
        </TiliValintaKonteksti.Provider>,
      );
      await user.click(screen.getByRole('combobox', { name: 'Tili, rivi 1' }));
      expect(tilit()).toEqual(['4000Ostot', '7800Toimistotarvikkeet', '1900Pankkitili']);
      await user.click(screen.getByRole('tab', { name: 'Viimeksi käytetyt' }));
      expect(tilit()).toEqual(['7800Toimistotarvikkeet', '1900Pankkitili']);
      await user.click(screen.getByRole('tab', { name: 'Kaikki' }));
      expect(tilit()).toEqual(['1900Pankkitili', '4000Ostot', '7800Toimistotarvikkeet']);
      await user.keyboard('00');
      // Haku: käytetyt ensin, kummassakin joukossa etusija.
      expect(tilit()).toEqual(['7800Toimistotarvikkeet', '1900Pankkitili', '4000Ostot']);
    });

    it('ilman suosikkeja ja käyttöä näytetään kaikki ilman välilehtiä', async () => {
      const user = userEvent.setup();
      render(<TiliValitsin tilit={KARTTA} ariaLabel="Tili, rivi 1" onValitse={vi.fn()} />);
      await user.click(screen.getByRole('combobox', { name: 'Tili, rivi 1' }));
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(tilit()).toHaveLength(3);
    });
  });
});
