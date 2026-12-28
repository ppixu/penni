import type { Tili } from '../accounts/tili.js';
import { AlvKoodi } from '../alv/koodit.js';
import type { Kuitti } from '../kuitti/kuitti.js';
import { tasmaa } from '../kuitti/tasmays.js';
import type { TositeVienti } from '../vouchers/types.js';
import { luoTositeMatchista } from './kuittiTosite.js';
import { summaTasmaa } from './tasmaytaTiliote.js';

/**
 * Jälkikäteen löytyneen kuitin alv kuitittoman oston vienteihin: sama jako kuin tiliotteen tuonnissa,
 * kun kuitti on kansiossa (`luoTositeMatchista`). Oston tili, kohdennus ja muut tiedot säilyvät,
 * eikä vastavienteihin (pankki) kosketa.
 *
 * null = vientejä ei muuteta: alv on jo valittu, oston rivejä on useita, kuitin summa tai erittely
 * ei täsmää, tai alv:tä ei ole tai sitä ei saa vähentää (edustus). Kirjan alv-velvollisuuden
 * tarkistaa kutsuja. Heittää ResourceErrorin, jos alv-tili puuttuu tilikartasta.
 */
export function taydennaKuitinAlv(
  viennit: readonly TositeVienti[],
  kuitti: Kuitti,
  chart: readonly Tili[],
): TositeVienti[] | null {
  if (viennit.some((v) => v.alvKoodi !== AlvKoodi.EIALV)) return null;
  const [osto, toinen] = viennit.filter((v) => v.debet !== 0);
  const vasta = viennit.find((v) => v !== osto);
  if (!osto || toinen || osto.debet < 0 || osto.kredit !== 0) return null;
  if (!vasta || vasta.tili === osto.tili || !summaTasmaa(kuitti, osto.debet)) return null;
  // Osittain luettu erittely veisi koko summan yhdelle kannalle.
  const { puutteita, erotusSnt } = tasmaa(kuitti);
  if (!kuitti.kaanteinenAlv && (puutteita || erotusSnt !== 0)) return null;

  const { viennit: jaetut } = luoTositeMatchista(
    { pvm: osto.pvm, nimi: '', maara: -osto.debet as typeof osto.debet },
    kuitti,
    chart,
    { menotili: osto.tili, pankkitili: vasta.tili },
  );
  const oston = jaetut.filter((v) => v.tili !== vasta.tili);
  if (oston.every((v) => v.alvKoodi === AlvKoodi.EIALV)) return null;
  const { kohdennus, merkkaukset, selite } = osto;
  const uudet = oston.map((v) =>
    v.tili === osto.tili
      ? { ...osto, ...v }
      : {
          ...v,
          ...(kohdennus !== undefined && { kohdennus }),
          ...(merkkaukset && { merkkaukset: [...merkkaukset] }),
          ...(selite && { selite }),
        },
  );
  return viennit.flatMap((v) => (v === osto ? uudet : [v]));
}
