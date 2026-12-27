import type { IsoDate } from '@penni/engine';
import { muotoilePvm } from '@penni/euro';
import type { ReactNode } from 'react';

export function ValmisMerkki({ children }: { children: ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded-full border border-[var(--positive-border)] bg-[var(--positive-soft)] px-[9px] py-[2px] text-[11.5px] font-semibold text-[var(--positive)]">
      {children}
    </span>
  );
}

/** Tulorekisteri-ilmoituksen tila: lähetetty, määräpäivä tai korostettu "Myöhässä". */
export function IlmoituksenTila({
  lahetetty,
  maarapaiva,
  tanaan,
}: {
  lahetetty: IsoDate | undefined;
  maarapaiva: IsoDate;
  tanaan: IsoDate;
}) {
  if (lahetetty !== undefined)
    return <ValmisMerkki>Lähetetty {muotoilePvm(lahetetty)}</ValmisMerkki>;
  return maarapaiva < tanaan ? (
    <span className="text-[12.5px] font-semibold text-[var(--danger)]">
      {`Myöhässä · Määräpäivä ${muotoilePvm(maarapaiva)}`}
    </span>
  ) : (
    <span className="text-[12.5px] text-[var(--text-muted)]">
      {`Määräpäivä ${muotoilePvm(maarapaiva)}`}
    </span>
  );
}
