import { Luonne, onko } from '../accounts/luonne.js';
import { type Tili, nimi } from '../accounts/tili.js';
import { TositeTyyppi } from './enums.js';
import type { TositeVienti } from './types.js';

/** Menotositteet: vain näiltä puuttuva kuitti on puute. */
const MENOT: readonly number[] = [
  TositeTyyppi.MENO,
  TositeTyyppi.KULULASKU,
  TositeTyyppi.SAAPUNUTVERKKOLASKU,
];

/**
 * Menotilit, joiden tosite on tiliote itse: pankki ei lähetä palvelumaksusta erillistä kuittia.
 * Tunnistus on nimestä, koska numero vaihtelee tilikartoittain (Penni 8030, Kitsas 8580…).
 */
const PANKIN_KULUT = /pank(in|kien|ki)\s*(palvelumaksu|kulu|kustannu)|rahaliikenteen (kulu|menot)/i;

/**
 * Kuuluuko tositteella olla kuitti tai ostolasku liitteenä? Kyllä, kun menotositteella on oston
 * kirjaus. Ei myynneillä, palkoilla, siirroilla, veroilla eikä pankin omilla kuluilla:
 * niiden puuttuva liite ei ole käyttäjän korjattavissa, ja turha varoitus peittäisi oikeat puutteet.
 */
export function odottaaKuittia(
  tosite: { tyyppi: number; viennit: readonly Pick<TositeVienti, 'tili' | 'debet' | 'kredit'>[] },
  tilit: ReadonlyMap<number, Tili>,
): boolean {
  if (!MENOT.includes(tosite.tyyppi)) return false;
  const debetit = tosite.viennit
    .filter((v) => v.debet > v.kredit)
    .map((v) => tilit.get(v.tili))
    .filter((t): t is Tili => t !== undefined);
  // Kesken jäänyt luonnos ilman tilejä: kuitista selviäisi, mitä ostettiin.
  if (debetit.length === 0) return true;
  // Velan tai veron maksu ja omistajan otto: ostolasku tai ilmoitus on toisella tositteella.
  const ostot = debetit.filter(
    (t) => !onko(t.luonne, Luonne.VIERASPAAOMA) && !onko(t.luonne, Luonne.OMAPAAOMA),
  );
  return ostot.some((t) => !PANKIN_KULUT.test(nimi(t)));
}
