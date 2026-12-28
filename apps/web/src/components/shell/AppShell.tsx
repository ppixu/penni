import { Historiaeleet } from '@/navigointi/Historiaeleet';
import { useRouterState } from '@tanstack/react-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar } from './Sidebar.js';
import { type Valikko, ValikkoKonteksti } from './valikko.js';

/** Sama raja kuin index.css:n `puhelin`-variantissa (Tailwindin md). */
const LEVEA = '(min-width: 48rem)';

export function AppShell({
  kirjanpito,
  palkat = false,
  kirjattavia = 0,
  children,
}: {
  kirjanpito: string;
  /** Palkanmaksu on käytössä: sivupalkissa näkyy Palkat. */
  palkat?: boolean;
  /** Kirjausta odottavien luonnosten määrä sivupalkkiin. */
  kirjattavia?: number;
  children: ReactNode;
}) {
  const [auki, setAuki] = useState(false);
  const nappi = useRef<HTMLButtonElement>(null);
  const sulkunappi = useRef<HTMLButtonElement>(null);
  const osoite = useRouterState({ select: (s) => s.location.href });
  const sulje = useCallback(() => setAuki(false), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: osoite on laukaisin — jokainen siirtymä (myös takaisin-ele) sulkee valikon
  useEffect(() => setAuki(false), [osoite]);

  useEffect(() => {
    if (!auki) return;
    sulkunappi.current?.focus();
    // window eikä document: palkin omat valikot (tilikausi, kirjanvaihto) ehtivät käsitellä
    // Escapen ensin ja estävät sen, jolloin vain ne sulkeutuvat.
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setAuki(false);
    };
    // Näytön levetessä (esim. kääntö vaakaan) palkki on taas pysyvästi näkyvissä.
    const levea = window.matchMedia?.(LEVEA);
    window.addEventListener('keydown', esc);
    levea?.addEventListener('change', sulje);
    return () => {
      window.removeEventListener('keydown', esc);
      levea?.removeEventListener('change', sulje);
      nappi.current?.focus();
    };
  }, [auki, sulje]);

  const valikko = useMemo<Valikko>(() => ({ auki, avaa: () => setAuki(true), nappi }), [auki]);

  return (
    <ValikkoKonteksti.Provider value={valikko}>
      <div className="flex h-screen print:block print:h-auto puhelin:h-dvh">
        {auki && (
          // biome-ignore lint/a11y/useKeyWithClickEvents: näppäimistöllä valikon sulkee Escape tai Sulje valikko
          <div
            data-testid="valikon-tausta"
            aria-hidden="true"
            onClick={sulje}
            className="fixed inset-0 z-30 hidden bg-black/30 puhelin:block"
          />
        )}
        <Sidebar
          kirjanpito={kirjanpito}
          palkat={palkat}
          kirjattavia={kirjattavia}
          auki={auki}
          onSulje={sulje}
          sulkunappi={sulkunappi}
        />
        <main
          inert={auki}
          className="flex min-w-0 flex-1 flex-col overflow-hidden print:overflow-visible"
        >
          {children}
        </main>
        <Historiaeleet />
      </div>
    </ValikkoKonteksti.Provider>
  );
}
