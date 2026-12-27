import { muotoilePvm } from '@penni/euro';
import type { Tyontekija } from '@penni/palkat';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { type AiempiAjo, vanhentuneetPidatykset } from './palkkaAjoTiedot.js';

/** Huomautus palkanmaksuista, joiden ennakonpidätys on vanhentunut aiemman ajon muututtua. */
export function VanhentuneetPidatykset({
  ajot,
  tyontekijat,
}: {
  ajot: readonly AiempiAjo[];
  tyontekijat: readonly Tyontekija[];
}) {
  const vanhentuneet = useMemo(
    () => vanhentuneetPidatykset(ajot, tyontekijat),
    [ajot, tyontekijat],
  );
  if (vanhentuneet.length === 0) return null;
  return (
    <div
      role="alert"
      aria-label="Ennakonpidätys on muuttunut"
      className="flex max-w-2xl flex-col gap-1 rounded-[8px] border border-[var(--warning)] px-4 py-3 text-[13px] text-[var(--text)]"
    >
      <p>
        Aiempaa palkanmaksua on muutettu, joten näiden palkanmaksujen tuloraja täyttyy eri kohdassa
        ja ennakonpidätys laskettaisiin nyt toisin. Tarkista ne vanhimmasta alkaen ja tallenna
        tarvittaessa uudelleen. Jos ilmoitus on jo lähetetty, korjaa se ensin Tulorekisterissä.
      </p>
      <ul className="list-disc pl-5">
        {vanhentuneet.map((a) => (
          <li key={a.id}>
            <Link to="/palkat/$id" params={{ id: String(a.id) }} className="underline">
              Palkanmaksu {muotoilePvm(a.pvm)}
            </Link>{' '}
            ({a.nimet.join(', ')})
          </li>
        ))}
      </ul>
    </div>
  );
}
