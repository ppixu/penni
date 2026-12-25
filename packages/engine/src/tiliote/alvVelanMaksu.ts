import { Luonne, onko } from '../accounts/luonne.js';
import type { Tili } from '../accounts/tili.js';
import { TositeTyyppi } from '../vouchers/enums.js';
import type { HistoriaTosite, KirjausEhdotus } from './ehdotaKirjaus.js';
import { normalisoiNimi } from './nimi.js';
import type { Tilitapahtuma } from './poimiTiliote.js';

/** Verohallinnon nimi pankin tiliotteella (suomeksi ja ruotsiksi), normalisoituna. */
const VEROTTAJA = /\b(verohallinto|skatteforvaltningen|skatteförvaltningen)\b/;

/**
 * Kirjatun alv-tilityksen maksu. Kun verohallinnolle maksetaan täsmälleen kirjatun, vielä
 * maksamattoman alv-tilityksen (ALVLASKELMA) verovelan määrä, vastatili on tilityksen
 * verovelkatili — ei se, mihin verottajalle on viimeksi maksettu. Pelkkä kirjaushistoria
 * ehdottaisi tavallisesti ennakkoveroja, koska niitä maksetaan samalle saajalle joka kuukausi:
 * tulos jäisi liian pieneksi ja alv-velka auki.
 *
 * Maksut ja tilitykset paritetaan lukumäärän mukaan vanhimmasta alkaen, jotta jo maksettu
 * tilitys ei kelpaa toiseen kertaan. Puhdas funktio.
 */
export function alvVelanMaksuEhdotus(
  tapahtuma: Tilitapahtuma,
  historia: readonly HistoriaTosite[],
  chart: readonly Tili[],
): KirjausEhdotus | undefined {
  if (tapahtuma.maara >= 0 || !VEROTTAJA.test(normalisoiNimi(tapahtuma.nimi))) return undefined;
  const maara = -tapahtuma.maara;
  const verovelkatilit = new Set(
    chart.filter((t) => onko(t.luonne, Luonne.VEROVELKA)).map((t) => t.numero),
  );

  const tilitykset = historia
    .filter((t) => t.tyyppi === TositeTyyppi.ALVLASKELMA && t.pvm <= tapahtuma.pvm)
    .flatMap((tosite) => {
      const velka = tosite.viennit.find((v) => v.kredit === maara && verovelkatilit.has(v.tili));
      return velka ? [{ tosite, tili: velka.tili }] : [];
    })
    .sort((a, b) => (a.tosite.pvm < b.tosite.pvm ? -1 : a.tosite.pvm > b.tosite.pvm ? 1 : 0));
  const vanhin = tilitykset[0];
  if (!vanhin) return undefined;

  const maksettu = historia
    .filter((t) => t.tyyppi !== TositeTyyppi.ALVLASKELMA && t.pvm >= vanhin.tosite.pvm)
    .flatMap((t) => t.viennit)
    .filter((v) => v.debet === maara && verovelkatilit.has(v.tili)).length;
  const avoin = tilitykset[maksettu];
  if (!avoin) return undefined;

  const ehdotus: KirjausEhdotus = {
    tili: avoin.tili,
    alvKoodi: 0,
    alvProsentti: 0,
    otsikko: `${avoin.tosite.otsikko ?? 'Arvonlisävero'}, maksu`,
    peruste: 'alvvelka',
  };
  if (avoin.tosite.id !== undefined) ehdotus.lahdeTosite = avoin.tosite.id;
  return ehdotus;
}
