import { tositeTunniste } from '@/raportit/kirjaRivit';
import { muotoileEuro, muotoilePvm } from '@penni/euro';
import { Link } from '@tanstack/react-router';
import type { KirjattuMaksu } from './kuukausiyhteenveto.js';

/** Maksutosite tekstinä: tunnus, päivä ja OmaVero-tilille kirjattu summa. */
export const maksuTekstina = ({ tosite, pvm, summa }: KirjattuMaksu): string =>
  `Tosite ${tositeTunniste(tosite) || tosite.id}, ${muotoilePvm(pvm)}, ${muotoileEuro(summa)}`;

export function KirjattuMaksuLinkki({ maksu }: { maksu: KirjattuMaksu }) {
  return (
    <Link
      to="/tositteet/$id"
      params={{ id: String(maksu.tosite.id) }}
      className="font-semibold tabular-nums underline"
    >
      {maksuTekstina(maksu)}
    </Link>
  );
}
