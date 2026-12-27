import type { AiempiAjo } from '@/palkat/palkkaAjoTiedot';
import type { IsoDate } from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { palkkatietoilmoituksenMaarapaiva } from '@penni/palkat';
import { Link } from '@tanstack/react-router';
import { IlmoituksenTila } from './IlmoituksenTila.js';

const OTSIKKO =
  'whitespace-nowrap px-[10px] pb-[7px] text-[9px] font-semibold uppercase tracking-[0.6px] text-[var(--text-subtle)]';
const SOLU = 'px-[10px] py-[9px]';

/** Palkanmaksut uusimmasta vanhimpaan: päivä, kausi, henkilöt, nettosumma ja ilmoituksen tila. */
export function PalkatLista({ ajot, tanaan }: { ajot: readonly AiempiAjo[]; tanaan: IsoDate }) {
  const rivit = [...ajot].sort((a, b) => b.pvm.localeCompare(a.pvm) || b.id - a.id);
  return (
    // shrink-0: sivun pystysuuntaisessa flexissä vieritettävä laatikko kutistuisi muuten olemattomiin.
    <div className="relative shrink-0 puhelin:overflow-x-auto puhelin:[&>table]:min-w-[720px]">
      <table aria-label="Palkanmaksut" className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr>
            <th className={`${OTSIKKO} text-left`}>Maksupäivä</th>
            <th className={`${OTSIKKO} text-left`}>Palkkakausi</th>
            <th className={`${OTSIKKO} text-left`}>Henkilöt</th>
            <th className={`${OTSIKKO} text-right`}>Nettopalkat</th>
            <th className={`${OTSIKKO} text-left`}>Palkkatietoilmoitus</th>
          </tr>
        </thead>
        <tbody>
          {rivit.map(({ id, pvm, palkka }) => (
            <tr
              key={id}
              className="border-t border-[var(--border)] hover:bg-[var(--bg-subtle)] [&>td]:align-top"
            >
              <td className={`${SOLU} whitespace-nowrap tabular-nums`}>
                <Link
                  to="/palkat/$id"
                  params={{ id: String(id) }}
                  aria-label={`Palkanmaksu ${muotoilePvm(pvm)}`}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  {muotoilePvm(pvm)}
                </Link>
              </td>
              <td className={`${SOLU} whitespace-nowrap tabular-nums`}>
                {muotoilePvm(palkka.kausiAlkaa)}–{muotoilePvm(palkka.kausiLoppuu)}
              </td>
              <td className={SOLU}>{palkka.henkilot.map((h) => h.nimi).join(', ')}</td>
              <td className={`${SOLU} whitespace-nowrap text-right tabular-nums`}>
                {muotoileEuro(
                  palkka.henkilot.reduce((s, h) => s + h.tulos.nettopalkka, 0) as Cents,
                )}
              </td>
              <td className={`${SOLU} whitespace-nowrap`}>
                <IlmoituksenTila
                  lahetetty={palkka.ilmoitus?.lahetetty}
                  maarapaiva={palkkatietoilmoituksenMaarapaiva(pvm)}
                  tanaan={tanaan}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
