import { TarkistettavatSivu } from '@/tarkistettavat/TarkistettavatSivu';
import { createFileRoute } from '@tanstack/react-router';

interface TarkistettavatHaku {
  /** Puuttuva = kirjattavat luonnokset. */
  nayta?: 'kuitit' | undefined;
}

export const Route = createFileRoute('/tarkistettavat')({
  // Avain nollataan aina: yläreitti päästää raa'an haun läpi, ja tuntematon arvo jäisi voimaan.
  validateSearch: (haku: Record<string, unknown>): TarkistettavatHaku => ({
    nayta: haku.nayta === 'kuitit' ? 'kuitit' : undefined,
  }),
  component: Tarkistettavat,
});

function Tarkistettavat() {
  const { nayta } = Route.useSearch();
  return <TarkistettavatSivu lehti={nayta ?? 'kirjattavat'} />;
}
