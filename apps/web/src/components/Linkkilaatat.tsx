import { cn } from '@/lib/utils';
import { Link } from '@tanstack/react-router';
import type { ComponentType } from 'react';

export interface Linkkilaatta {
  to: string;
  otsikko: string;
  teksti: string;
  ikoni: ComponentType<{ className?: string }>;
}

/** Rivi isoja linkkejä: kojelaudan päätoiminnot ja asetusten omat sivut. */
export function Linkkilaatat({
  nimi,
  laatat,
  className,
}: {
  nimi: string;
  laatat: readonly Linkkilaatta[];
  className?: string;
}) {
  return (
    <ul
      aria-label={nimi}
      className={cn(
        'grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[10px] puhelin:grid-cols-2',
        className,
      )}
    >
      {laatat.map(({ to, otsikko, teksti, ikoni: Ikoni }) => (
        <li key={to}>
          <Link
            to={to}
            className="flex h-full items-start gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-3 hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] puhelin:flex-col puhelin:gap-2"
          >
            <Ikoni className="mt-[1px] h-[18px] w-[18px] shrink-0 text-[var(--accent)]" />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-[var(--text)]">{otsikko}</span>
              <span className="mt-[2px] block text-[12px] text-[var(--text-muted)]">{teksti}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
