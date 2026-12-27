import { tositeTunniste } from '@/raportit/kirjaRivit';
import { TositeTila } from '@penni/engine';
import { muotoileEuro, muotoilePvm } from '@penni/euro';
import { Link } from '@tanstack/react-router';
import type { KohdistettuMaksu } from './kuukausiyhteenveto.js';

/** Maksutosite tekstinä: tunnus (tai Luonnos), päivä ja OmaVero-tilin summa. */
export const maksuTekstina = ({ tosite, pvm, summa }: KohdistettuMaksu): string =>
  `${tosite.tila < TositeTila.KIRJANPIDOSSA ? 'Luonnos' : `Tosite ${tositeTunniste(tosite) || tosite.id}`}, ${muotoilePvm(pvm)}, ${muotoileEuro(summa)}`;

export function KirjattuMaksuLinkki({ maksu }: { maksu: KohdistettuMaksu }) {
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
