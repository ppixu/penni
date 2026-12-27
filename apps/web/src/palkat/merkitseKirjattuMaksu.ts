import type { KpClient } from '@penni/asiakas';
import { kirjatutMaksut } from './kuukausiyhteenveto';
import { PalkkaAjoVirhe } from './palkkaAjoTiedot';

/**
 * "Maksu on jo kirjattu": merkitsee kuukauden avoimet erät jo kirjatulle maksutositteelle. Kirja
 * luetaan tuoreena, ja tosite tallennetaan tavallista päivityspolkua (tilikauden lukitus,
 * tarkastukset ja tositeloki). Tilien saldot ja tositteen summat eivät muutu.
 */
export async function merkitseKirjattuMaksu(
  client: KpClient,
  kuukausi: string,
  tositeId: number,
): Promise<void> {
  const tositteet = await client.listaaTositteet({});
  const tosite = await client.haeTosite(tositeId);
  const maksu = kirjatutMaksut(
    tositteet.flatMap((t) => (t.id !== tositeId ? [t] : tosite ? [tosite] : [])),
    kuukausi,
  ).find((m) => m.tosite.id === tositeId);
  if (!tosite || !maksu?.kohdistettu) {
    throw new PalkkaAjoVirhe(
      'SYOTE',
      'Kuukauden avoin summa tai maksutosite on muuttunut. Tarkista tilanne ennen merkitsemistä.',
    );
  }
  const { id: _id, tunniste: _tunniste, ...kentat } = tosite;
  await client.paivitaTosite(tositeId, { ...kentat, viennit: maksu.kohdistettu });
}
