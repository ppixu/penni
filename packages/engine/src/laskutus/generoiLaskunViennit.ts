import { type Cents, Euro, roundHalfAway } from '@penni/euro';
import { AlvKoodi, alvKoodilla } from '../alv/koodit.js';
import { normalisoiMerkkaukset } from '../kohdennukset/kohdennus.js';
import { Maksutapa, VientiTyyppi } from '../vouchers/enums.js';
import { nettoYhteensaCents } from '../vouchers/rivi.js';
import type { IsoDate, TositeRivi, TositeVienti } from '../vouchers/types.js';

/** Resolved account numbers a sales invoice posts to. */
export interface LaskuTilit {
  saatava: number; // AR (LaskuSaatavaTili)
  kateinen: number; // cash (LaskuKateistili)
  kortti: number; // card (LaskuKorttitili)
  oletusMyynti: number; // default revenue account when rivi.tili unset (OletusMyyntitili)
  alvVelka: number; // VAT payable (AlvVelkaTili)
  kohdentamatonAlvVelka: number; // KOHDENTAMATONALVVELKA (maksuperusteinen deferral target)
  ennakkosaatavat: number; // ennakkolaskun saatava (LaskuEnnakkosaatavat, 1715); 0 = ei asetettu
  ennakkotili: number; // saadut ennakot (LaskuEnnakkotili, 2861); 0 = ei asetettu
  ennakkoAlv: number; // ennakkolaskun lykätty alv (LaskuEnnakkoALV, 29392); 0 = ei asetettu
}

export interface LaskunViennitSyote {
  rivit: TositeRivi[];
  maksutapa: number; // Maksutapa
  pvm: IsoDate;
  otsikko?: string; // becomes each vienti.selite
  tilit: LaskuTilit;
  maksuperusteinen?: boolean; // defer VAT to the holding account (cash-basis)
  jakso?: { alkaa: IsoDate; loppuu: IsoDate }; // laskutusjakso: kirjoitetaan vain tulovienteihin
}

interface AlvRyhmatiedot {
  alvKoodi: number;
  alvProsentti: number;
  netto: Cents;
}

interface Tuloryhma extends AlvRyhmatiedot {
  tili: number;
  vahennys: boolean;
  kohdennus: number;
  merkkaukset: number[] | undefined;
}

function vastatili(maksutapa: number, tilit: LaskuTilit): number {
  switch (maksutapa) {
    case Maksutapa.KATEINEN:
      return tilit.kateinen;
    case Maksutapa.KORTTIMAKSU:
      return tilit.kortti;
    case Maksutapa.ENNAKKOLASKU:
      return tilit.ennakkosaatavat;
    default:
      return tilit.saatava;
  }
}

function alvKirjaustapa(tilit: LaskuTilit, ennakkolasku: boolean, maksuperusteinen: boolean) {
  const kohdentamaton = AlvKoodi.MAKSUPERUSTEINEN_KOHDENTAMATON;
  if (ennakkolasku) {
    return {
      tili: tilit.ennakkoAlv,
      myyntikoodi: AlvKoodi.ENNAKKOLASKU_MYYNTI,
      offset: kohdentamaton,
    };
  }
  if (maksuperusteinen) {
    return {
      tili: tilit.kohdentamatonAlvVelka,
      myyntikoodi: AlvKoodi.MAKSUPERUSTEINEN_MYYNTI,
      offset: kohdentamaton,
    };
  }
  return { tili: tilit.alvVelka, myyntikoodi: AlvKoodi.MYYNNIT_NETTO, offset: AlvKoodi.ALVKIRJAUS };
}

export function generoiLaskunViennit(syote: LaskunViennitSyote): TositeVienti[] {
  const { maksutapa, pvm, otsikko, tilit, maksuperusteinen = false, jakso } = syote;
  const ennakkolasku = maksutapa === Maksutapa.ENNAKKOLASKU;
  const nolla = Euro.fromCents(0);
  const tuloryhmat = new Map<string, Tuloryhma>();
  const alvRyhmat = new Map<string, AlvRyhmatiedot>();

  for (const rivi of syote.rivit) {
    const netto = nettoYhteensaCents(rivi);
    if (netto === 0) continue;

    const { alvKoodi, alvProsentti } = rivi;
    const vahennys = !ennakkolasku && rivi.ennakkoTosite != null;
    const oletustili = vahennys ? tilit.ennakkotili : tilit.oletusMyynti;
    const tili = ennakkolasku ? tilit.ennakkotili : (rivi.tili ?? oletustili);
    const kohdennus = vahennys ? 0 : (rivi.kohdennus ?? 0);
    const merkkaukset = vahennys ? undefined : normalisoiMerkkaukset(rivi.merkkaukset);

    const tuloavain = JSON.stringify([
      tili,
      kohdennus,
      alvKoodi,
      alvProsentti,
      merkkaukset,
      vahennys,
    ]);
    const tuloryhma = tuloryhmat.get(tuloavain);
    if (tuloryhma) tuloryhma.netto = Euro.add(tuloryhma.netto, netto);
    else
      tuloryhmat.set(tuloavain, {
        tili,
        vahennys,
        kohdennus,
        merkkaukset,
        alvKoodi,
        alvProsentti,
        netto,
      });

    const alvAvain = JSON.stringify([alvKoodi, alvProsentti]);
    const alvRyhma = alvRyhmat.get(alvAvain);
    if (alvRyhma) alvRyhma.netto = Euro.add(alvRyhma.netto, netto);
    else alvRyhmat.set(alvAvain, { alvKoodi, alvProsentti, netto });
  }

  const yhteiset = { pvm, ...(otsikko ? { selite: otsikko } : {}) };
  const jaksoKentat =
    jakso && !ennakkolasku ? { jaksoalkaa: jakso.alkaa, jaksoloppuu: jakso.loppuu } : {};
  const alvKirjaus = alvKirjaustapa(tilit, ennakkolasku, maksuperusteinen);
  const tulot: TositeVienti[] = [];
  const vahennykset: TositeVienti[] = [];
  const alvit: TositeVienti[] = [];
  let yhteensa = nolla;

  for (const ryhma of tuloryhmat.values()) {
    const { tili, netto, alvKoodi, alvProsentti, kohdennus, merkkaukset } = ryhma;
    yhteensa = Euro.add(yhteensa, netto);
    const kirjaus = {
      ...yhteiset,
      tili,
      alvKoodi,
      alvProsentti,
      tyyppi: VientiTyyppi.MYYNTI + VientiTyyppi.KIRJAUS,
    };
    if (ryhma.vahennys) {
      vahennykset.push({ ...kirjaus, debet: Euro.sub(nolla, netto), kredit: nolla });
      continue;
    }
    tulot.push({
      ...kirjaus,
      ...jaksoKentat,
      debet: nolla,
      kredit: netto,
      alvKoodi: alvKoodi === AlvKoodi.MYYNNIT_NETTO ? alvKirjaus.myyntikoodi : alvKoodi,
      ...(kohdennus !== 0 ? { kohdennus } : {}),
      ...(merkkaukset ? { merkkaukset: [...merkkaukset] } : {}),
    });
  }

  for (const { alvKoodi, alvProsentti, netto } of alvRyhmat.values()) {
    if (alvKoodi !== AlvKoodi.MYYNNIT_NETTO) continue;
    const vero = Euro.fromCents(roundHalfAway((netto * alvProsentti) / 100));
    if (vero === 0) continue;
    yhteensa = Euro.add(yhteensa, vero);
    alvit.push({
      ...yhteiset,
      tili: alvKirjaus.tili,
      debet: nolla,
      kredit: vero,
      alvKoodi: alvKoodilla(alvKirjaus.myyntikoodi, alvKirjaus.offset),
      alvProsentti,
      tyyppi: VientiTyyppi.MYYNTI + VientiTyyppi.ALVKIRJAUS,
    });
  }

  return [
    {
      ...yhteiset,
      tili: vastatili(maksutapa, tilit),
      debet: yhteensa,
      kredit: nolla,
      alvKoodi: AlvKoodi.EIALV,
      alvProsentti: 0,
      tyyppi: VientiTyyppi.MYYNTI + VientiTyyppi.VASTAKIRJAUS,
    },
    ...tulot,
    ...vahennykset,
    ...alvit,
  ];
}
