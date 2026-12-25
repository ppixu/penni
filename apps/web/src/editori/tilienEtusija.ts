import { Luonne, type LuonneArvo, type Tili, TositeTyyppi, onko } from '@penni/engine';

/** Tilit, jotka nostetaan tilivalitsimen suosikeissa ja viimeksi käytetyissä ensimmäisiksi. */
export type Etusija = (tili: Tili) => boolean;

const luonteella =
  (luonne: LuonneArvo): Etusija =>
  (t) =>
    onko(t.luonne, luonne);
const PANKIT = luonteella(Luonne.PANKKITILI);
const KULUT = luonteella(Luonne.MENO);
const TULOT = luonteella(Luonne.TULO);

/**
 * Mitä tilejä rivi todennäköisesti tarvitsee: tasaavalla rivillä pankkitilejä, muuten menossa
 * kulutilejä ja tulossa tulotilejä. Muilla tyypeillä ei etusijaa.
 */
export function tilienEtusija(tyyppi: number | undefined, tasaava: boolean): Etusija | undefined {
  if (tasaava) return PANKIT;
  if (tyyppi === TositeTyyppi.MENO) return KULUT;
  if (tyyppi === TositeTyyppi.TULO) return TULOT;
  return undefined;
}

/** Etusijalla olevat ensin; muuten järjestys säilyy kummassakin joukossa. */
export function etusijajarjestys(tilit: readonly Tili[], etusija: Etusija | undefined): Tili[] {
  if (!etusija) return [...tilit];
  return [...tilit.filter(etusija), ...tilit.filter((t) => !etusija(t))];
}
