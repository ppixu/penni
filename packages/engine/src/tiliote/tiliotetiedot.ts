import { muotoilePvm } from '@penni/euro';
import type { IsoDate, TilioteTiedot } from '../vouchers/types.js';
import type { Tiliote } from './poimiKuukausitiliote.js';

/** Luettu tiliote tositteen tiedoiksi pankkitilille `tili`. null ilman kautta. */
export function tilioteTiedoiksi(
  tiliote: Pick<Tiliote, 'kausi' | 'alkusaldo' | 'loppusaldo'>,
  tili: number,
  iban?: string,
): TilioteTiedot | null {
  if (!tiliote.kausi) return null;
  const t: TilioteTiedot = { tili, alkupvm: tiliote.kausi.alkaa, loppupvm: tiliote.kausi.loppuu };
  if (iban) t.iban = iban;
  if (tiliote.alkusaldo !== undefined) t.alkusaldo = tiliote.alkusaldo;
  if (tiliote.loppusaldo !== undefined) t.loppusaldo = tiliote.loppusaldo;
  return t;
}

function kuukaudenViimeinen(iso: IsoDate): IsoDate {
  const v = Number(iso.slice(0, 4));
  const k = Number(iso.slice(5, 7));
  return new Date(Date.UTC(v, k, 0)).toISOString().slice(0, 10);
}

/** "Tiliote 9/2026" kokonaiselle kalenterikuukaudelle, muuten "Tiliote 1.9.2026–15.9.2026". */
export function tiliotteenOtsikko(t: Pick<TilioteTiedot, 'alkupvm' | 'loppupvm'>): string {
  const koko =
    t.alkupvm.endsWith('-01') &&
    t.alkupvm.slice(0, 7) === t.loppupvm.slice(0, 7) &&
    kuukaudenViimeinen(t.alkupvm) === t.loppupvm;
  return koko
    ? `Tiliote ${Number(t.alkupvm.slice(5, 7))}/${t.alkupvm.slice(0, 4)}`
    : `Tiliote ${muotoilePvm(t.alkupvm)}–${muotoilePvm(t.loppupvm)}`;
}
