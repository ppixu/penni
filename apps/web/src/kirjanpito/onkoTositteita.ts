import type { KpClient } from '@penni/asiakas';
import type { TositeFilter } from '@penni/engine';

const TILAT: readonly NonNullable<TositeFilter['bucket']>[] = [
  'kirjanpidossa',
  'luonnos',
  'saapuneet',
  'malli',
  'poistetut',
];

/** Onko kirjassa yhtään tositetta millään tilikaudella: myös luonnokset, mallit ja poistetut. */
export async function onkoTositteita(client: KpClient): Promise<boolean> {
  const listat = await Promise.all(TILAT.map((bucket) => client.listaaTositteet({ bucket })));
  return listat.some((lista) => lista.length > 0);
}
