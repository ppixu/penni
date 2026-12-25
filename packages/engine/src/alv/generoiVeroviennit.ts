import type { Cents } from '@penni/euro';
import { Euro } from '@penni/euro';
import { Luonne } from '../accounts/luonne.js';
import { type Tili, tiliTyypilla } from '../accounts/tili.js';
import { normalisoiMerkkaukset } from '../kohdennukset/kohdennus.js';
import { ResourceError } from '../resources/storage.js';
import { VientiTyyppi } from '../vouchers/enums.js';
import type { IsoDate, TositeVienti } from '../vouchers/types.js';
import { bruttoNetosta, nettoBrutosta } from './kannat.js';
import { AlvKoodi, alvKoodilla, veroTyyppi } from './koodit.js';

/** One taxable base line to expand into base + VAT leg(s). */
export interface VerollinenRivi {
  tili: number;
  alvKoodi: number;
  alvProsentti: number;
  /** entered amount (interpreted per `bruttoSyotto`). */
  maara: Cents;
  /** true: `maara` is gross; false: net. */
  bruttoSyotto: boolean;
  /** where the base posting goes: income => 'kredit', expense => 'debet'. */
  puoli: 'debet' | 'kredit';
  pvm: IsoDate;
  /** reverse-charge deduction right; default true. */
  alvVahennys?: boolean;
  kohdennus?: number;
  merkkaukset?: number[];
  selite?: string;
}

function vahennystili(chart: readonly Tili[], maksuperusteinen: boolean): number {
  const tili = tiliTyypilla(
    chart,
    maksuperusteinen ? Luonne.KOHDENTAMATONALVSAATAVA : Luonne.ALVSAATAVA,
  );
  if (tili) return tili.numero;
  if (maksuperusteinen) {
    throw new ResourceError(
      'EIKOHDENTAMATONTILIA',
      'Maksuperusteisen alv:n kohdentamaton saatavatili puuttuu tilikartasta',
    );
  }
  throw new ResourceError('EIALVTILIA', 'ALV-tiliä (saatava) ei löydy tilikartasta');
}

export function generoiVeroviennit(
  rivit: readonly VerollinenRivi[],
  chart: readonly Tili[],
  maksuperusteinen = false,
): TositeVienti[] {
  const viennit: TositeVienti[] = [];
  for (const rivi of rivit) {
    const { alvKoodi, puoli, maara } = rivi;
    const laji = veroTyyppi(alvKoodi);
    const nollalaji = laji?.nollalaji ?? alvKoodi === AlvKoodi.EIALV;
    const alvProsentti = nollalaji ? 0 : rivi.alvProsentti;
    const suunta = puoli === 'debet' ? VientiTyyppi.OSTO : VientiTyyppi.MYYNTI;
    const merkkaukset = normalisoiMerkkaukset(rivi.merkkaukset);

    function kirjaa(tili: number, koodi: number, tyyppi: number, summa: Cents, sivu = puoli) {
      viennit.push({
        tili,
        debet: sivu === 'debet' ? summa : Euro.fromCents(0),
        kredit: sivu === 'kredit' ? summa : Euro.fromCents(0),
        alvKoodi: koodi,
        alvProsentti,
        tyyppi: suunta + tyyppi,
        pvm: rivi.pvm,
        ...(rivi.kohdennus !== undefined && { kohdennus: rivi.kohdennus }),
        ...(merkkaukset && { merkkaukset: [...merkkaukset] }),
        ...(rivi.selite && { selite: rivi.selite }),
      });
    }

    if (laji?.marginaali) {
      kirjaa(rivi.tili, alvKoodi, VientiTyyppi.KIRJAUS, maara);
      continue;
    }

    const nettoOsto = alvKoodi === AlvKoodi.OSTOT_NETTO;
    const nettoMyynti = alvKoodi === AlvKoodi.MYYNNIT_NETTO;
    const kaanteinen = laji?.kaanteinen;
    const netto = rivi.bruttoSyotto ? nettoBrutosta(maara, alvProsentti) : maara;
    const brutto = rivi.bruttoSyotto ? maara : bruttoNetosta(maara, alvProsentti);
    const vero = Euro.sub(brutto, netto);
    const kohdentamaton = maksuperusteinen && nettoOsto;
    const perusKoodi = kohdentamaton ? AlvKoodi.MAKSUPERUSTEINEN_OSTO : alvKoodi;
    const perusMaara = nettoOsto || nettoMyynti || kaanteinen ? netto : brutto;
    kirjaa(rivi.tili, perusKoodi, VientiTyyppi.KIRJAUS, perusMaara);

    const vahennys = rivi.alvVahennys ?? true;
    if ((nettoOsto || kaanteinen) && vahennys) {
      const lisa = kohdentamaton ? AlvKoodi.MAKSUPERUSTEINEN_KOHDENTAMATON : AlvKoodi.ALVVAHENNYS;
      kirjaa(
        vahennystili(chart, kohdentamaton),
        alvKoodilla(perusKoodi, lisa),
        VientiTyyppi.ALVKIRJAUS,
        vero,
      );
    }
    if (nettoMyynti || kaanteinen) {
      const velkatili = tiliTyypilla(chart, Luonne.ALVVELKA);
      if (!velkatili)
        throw new ResourceError('EIALVTILIA', 'ALV-tiliä (velka) ei löydy tilikartasta');
      const vastapuoli = puoli === 'debet' ? 'kredit' : 'debet';
      kirjaa(
        velkatili.numero,
        alvKoodilla(alvKoodi, AlvKoodi.ALVKIRJAUS),
        VientiTyyppi.ALVKIRJAUS,
        vero,
        kaanteinen ? vastapuoli : puoli,
      );
    }
    if (kaanteinen && !vahennys) {
      kirjaa(rivi.tili, AlvKoodi.VAHENNYSKELVOTON, VientiTyyppi.VAHENNYSKELVOTON, vero);
    }
  }
  return viennit;
}
