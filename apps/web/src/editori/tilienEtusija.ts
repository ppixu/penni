import { Luonne, type LuonneArvo, type Tili, TositeTyyppi, nimi, onko } from '@penni/engine';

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

/** Alkaako jokin nimen sana haulla ("toimisto" → "Toimistotarvikkeet", ei "Tilitoimistopalvelut"). */
function sananAlussa(teksti: string, haku: string): boolean {
  for (let i = teksti.indexOf(haku); i !== -1; i = teksti.indexOf(haku, i + 1))
    if (i === 0 || !/[\p{L}\p{N}]/u.test(teksti.charAt(i - 1))) return true;
  return false;
}

/**
 * Kirjoitetun haun osumat järjestykseen, jossa Enter valitsee todennäköisimmän tilin:
 * tarkka tilinumero, numerohaussa haulla alkavat numerot, aiemmin käytetyt tilit, etusijalla
 * olevat (menossa kulutilit, tulossa tulotilit) ja sanan alusta osuvat. Muuten järjestys säilyy,
 * eikä yhtään osumaa jätetä pois.
 */
export function hakujarjestys(
  osumat: readonly Tili[],
  haku: string,
  {
    etusija,
    kaytetyt,
  }: { etusija?: Etusija | undefined; kaytetyt?: { has(numero: number): boolean } | undefined },
): Tili[] {
  const q = haku.trim().toLowerCase();
  const numerohaku = /^\d+$/.test(q);
  const ehdot: Etusija[] = [
    (t) => String(t.numero) === q,
    (t) => numerohaku && String(t.numero).startsWith(q),
    (t) => kaytetyt?.has(t.numero) ?? false,
    (t) => etusija?.(t) ?? false,
    (t) => sananAlussa(nimi(t).toLowerCase(), q),
  ];
  return osumat
    .map((tili) => ({ tili, ehdot: ehdot.map((e) => e(tili)) }))
    .sort((a, b) => {
      const i = a.ehdot.findIndex((taytetty, n) => taytetty !== b.ehdot[n]);
      return i === -1 ? 0 : a.ehdot[i] ? -1 : 1;
    })
    .map((x) => x.tili);
}
