import { TositeTyyppi } from '@penni/engine';
import type { TositeEditoriTila, VientiRivi } from './types.js';

/** Mitä täsmäyspalkki neuvoo tekemään, kun kirjaus on kesken. */
export interface Tasmaysohje {
  teksti: string;
  /** Vastarivi puuttuu kokonaan: palkki tarjoaa painikkeen, joka lisää sen. */
  lisaaRivi: boolean;
}

/** Puoli, jolla raha liikkuu, ja sitä vastaava kysymys. */
const MAKSU: Record<number, { puoli: 'debet' | 'kredit'; teksti: string } | undefined> = {
  [TositeTyyppi.MENO]: { puoli: 'kredit', teksti: 'Valitse vielä, miltä tililtä maksoit.' },
  [TositeTyyppi.TULO]: { puoli: 'debet', teksti: 'Valitse vielä, mille tilille raha tuli.' },
};

const summallinen = (r: VientiRivi) => r.debetSnt !== 0 || r.kreditSnt !== 0;

/**
 * Seuraava vaihe, kun riviltä puuttuu tili tai menosta tai tulosta puuttuu toinen puoli.
 * Null, kun neuvottavaa ei ole (tyhjä, valmis tai summat vain eroavat).
 */
export function tasmaysohje({
  rows,
  tyyppi,
}: Pick<TositeEditoriTila, 'rows' | 'tyyppi'>): Tasmaysohje | null {
  const summat = rows.filter(summallinen);
  const maksu = MAKSU[tyyppi];

  const tiliton = summat.find((r) => r.tili === undefined);
  if (tiliton) {
    const puoli = tiliton.kreditSnt !== 0 ? 'kredit' : 'debet';
    return {
      teksti:
        maksu?.puoli === puoli
          ? maksu.teksti
          : `Valitse vielä tili riville ${rows.indexOf(tiliton) + 1}.`,
      lisaaRivi: false,
    };
  }

  if (!maksu || summat.length === 0) return null;
  const debet = summat.some((r) => r.debetSnt !== 0);
  const kredit = summat.some((r) => r.kreditSnt !== 0);
  if (debet && kredit) return null;
  // Vastatili on jo valittu, vain sen summa puuttuu.
  const summaton = rows.findIndex((r) => r.tili !== undefined && !summallinen(r));
  if (summaton !== -1)
    return { teksti: `Lisää vielä summa riville ${summaton + 1}.`, lisaaRivi: false };
  const puuttuu = debet ? 'kredit' : 'debet';
  return {
    teksti: maksu.puoli === puuttuu ? maksu.teksti : 'Valitse vielä vastatili.',
    lisaaRivi: true,
  };
}
