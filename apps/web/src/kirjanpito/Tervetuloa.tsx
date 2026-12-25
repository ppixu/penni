import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/components/ui/button';
import { annaKirjatSilta, onkoKirjatSilta } from '@/kirjat/silta';
import { siivoaIpcVirhe } from '@/tasmays/ipcVirhe';
import { onkoTyopoyta } from '@/tuonti/silta';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

const DEMON_OSOITE = 'https://demo.penni.pro';

/** Etusivu, kun kirjanpitoa ei ole vielä luotu (ks. useKayttamatonKirja). */
export function Tervetuloa() {
  const [virhe, setVirhe] = useState<string | null>(null);
  const tyopoyta = onkoTyopoyta();

  async function avaa() {
    setVirhe(null);
    try {
      await annaKirjatSilta().valitseKirja();
    } catch (e) {
      setVirhe(siivoaIpcVirhe(e instanceof Error ? e.message : String(e)));
    }
  }

  return (
    <>
      <TopBar otsikko="Kojelauta" />
      <section
        aria-label="tervetuloa"
        className="flex flex-1 flex-col gap-5 overflow-auto px-[22px] py-5"
      >
        <h1 className="text-[20px] font-[650] tracking-[-0.3px]">Tervetuloa Penniin</h1>
        <p className="-mt-3 max-w-md text-[13.5px] text-[var(--text-muted)]">
          Penni on pienen yrityksen kirjanpito-ohjelma: tositteet, arvonlisävero, laskut ja
          tilinpäätös samassa paikassa.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/uusikirjanpito">Luo kirjanpito</Link>
          </Button>
          {onkoKirjatSilta() && (
            <Button type="button" variant="sec" onClick={() => void avaa()}>
              Avaa kirjanpito…
            </Button>
          )}
          {tyopoyta && (
            <Button asChild variant="sec">
              <Link to="/tuonti">Tuo Kitsaksesta</Link>
            </Button>
          )}
        </div>
        {virhe && (
          <p role="alert" className="max-w-md text-[12.5px] text-[var(--danger)]">
            {virhe}
          </p>
        )}
        <p className="text-[12.5px]">
          {/* Työpöydällä pääprosessi avaa ulkoisen linkin järjestelmän selaimessa vain, kun se
              avautuisi samaan ikkunaan (paa.ts: will-navigate); uudet ikkunat estetään. */}
          <a
            href={DEMON_OSOITE}
            {...(tyopoyta ? {} : { target: '_blank', rel: 'noreferrer' })}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Kokeile esimerkkikirjanpitoa
          </a>
        </p>
      </section>
    </>
  );
}
