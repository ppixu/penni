import { cn } from '@/lib/utils';
import type { ListattuTosite, Tili } from '@penni/engine';
import { muotoileEuro } from '@penni/euro';
import { rivinSumma } from './arvio.js';

/** Summa etumerkillä: tulo plussalla ja vihreänä, meno miinuksella; siirto ilman merkkiä. */
export function RivinSumma({
  tosite,
  tilit,
}: {
  tosite: ListattuTosite;
  tilit: ReadonlyMap<number, Tili>;
}) {
  const { summa, suunta } = rivinSumma(tosite, tilit);
  const tulo = suunta && summa > 0;
  return (
    <span className={cn('whitespace-nowrap', tulo && 'text-[var(--positive)]')}>
      {tulo ? '+' : ''}
      {muotoileEuro(summa)}
    </span>
  );
}
