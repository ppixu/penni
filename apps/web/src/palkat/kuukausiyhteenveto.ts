import {
  type IsoDate,
  type PalkkaAjo,
  type StoredTosite,
  TositeTila,
  TositeTyyppi,
  type TositeVienti,
} from '@penni/engine';
import type { Cents } from '@penni/euro';
import {
  erillisilmoituksenMaarapaiva,
  omaVeroEraPaiva,
  palkkatietoilmoituksenMaarapaiva,
} from '@penni/palkat';
import { type AiempiAjo, PalkkaAjoVirhe, palkkaAjotTositteista } from './palkkaAjoTiedot';
import type { ErillisMerkinta } from './usePalkatAsetukset';

/**
 * Palkanmaksun kuukausitason laskenta (puhdas): maksukuukauden ilmoitukset ja OmaVero-velka sekä
 * OmaVero-maksun viennit. Erä on palkka-ajon tositteen id (tallennaPalkkaAjo.ts).
 */

export interface KuukausiYhteenveto {
  /** Maksukuukausi VVVV-KK. */
  kuukausi: string;
  ajot: { tositeId: number; maksupaiva: IsoDate; lahetetty?: IsoDate; maarapaiva: IsoDate }[];
  ennakonpidatys: Cents;
  sava: Cents;
  /** Kuukauden ajojen avoin OmaVero-velka; positiivinen = maksamatta. Kesken jääneet mukana. */
  avoinEra: Cents;
  /**
   * Ajot, joiden OmaVero-velalla ei ole erää: tallennus jäi kesken (tallennaPalkkaAjo.ts), joten
   * maksua ei voi kohdistaa ennen kuin ajo tallennetaan uudelleen.
   */
  keskenAjot: { tositeId: number; maksupaiva: IsoDate; lahetetty: boolean }[];
  erillisilmoitusLahetetty?: IsoDate;
  /** Ilmoitettu sairausvakuutusmaksu (null = ei palkanmaksua); puuttuu vanhasta merkinnästä. */
  erillisilmoitusSava?: Cents | null;
  erillisilmoitusMaarapaiva: IsoDate;
  omaVeroEraPaiva: IsoDate;
  /** Koko kirjan vakuutusmaksuvelat (samat joka kuukaudella). */
  tyelVelka: Cents;
  tvrVelka: Cents;
}

export const kuukausiPaivasta = (pvm: IsoDate): string => pvm.slice(0, 7);

/** "2026-04" → "4/2026". */
export function kuukausiTekstina(kuukausi: string): string {
  const [v, k] = kuukausi.split('-');
  return `${Number(k)}/${v}`;
}

/** Erillisilmoituksen summa maksukuukaudelta: ajojen sava yhteensä, null = ei palkanmaksua. */
export function kuukaudenSava(ajot: readonly AiempiAjo[], kuukausi: string): Cents | null {
  const omat = ajot.filter((a) => kuukausiPaivasta(a.pvm) === kuukausi);
  if (omat.length === 0) return null;
  return omat.flatMap((a) => a.palkka.henkilot).reduce((s, h) => s + h.tulos.sava, 0) as Cents;
}

/** Erien saldot kirjatuista tositteista: Σ(debet − kredit), kuten moottorin `queryErat`. */
export function eraSaldot(tositteet: readonly StoredTosite[]): Map<number, Cents> {
  const saldot = new Map<number, Cents>();
  for (const t of tositteet) {
    if (t.tila < TositeTila.KIRJANPIDOSSA) continue;
    for (const v of t.viennit) {
      if (v.era == null) continue;
      saldot.set(v.era, ((saldot.get(v.era) ?? 0) + v.debet - v.kredit) as Cents);
    }
  }
  return saldot;
}

/** Ajosta OmaVeroon maksettava summa: ennakonpidätykset ja sairausvakuutusmaksu. */
const omaVeroSumma = (palkka: PalkkaAjo): number =>
  palkka.henkilot.reduce((s, h) => s + h.tulos.ennakonpidatys + h.tulos.sava, 0);

/** Kirjatut ajot, joilla on OmaVero-velkaa mutta ei yhtään omaa erävientiä. */
function erattomatAjot(tositteet: readonly StoredTosite[]): Set<number> {
  return new Set(
    palkkaAjotTositteista(tositteet.filter((t) => !t.viennit.some((v) => v.era === t.id)))
      .filter((a) => omaVeroSumma(a.palkka) > 0)
      .map((a) => a.id),
  );
}

/**
 * Yhteenveto maksukuukausittain, uusin ensin. Mukana ovat kuukaudet, joilla on palkka-ajo tai
 * lähetetyksi merkitty erillisilmoitus, sekä `lisakuukaudet` ("ei palkanmaksua" -ilmoitusta varten).
 */
export function kuukausiyhteenvedot(
  tositteet: readonly StoredTosite[],
  erat: ReadonlyMap<number, Cents>,
  erillis: Record<string, ErillisMerkinta>,
  saldot: { tyel: Cents; tvr: Cents },
  lisakuukaudet: readonly string[] = [],
): KuukausiYhteenveto[] {
  const ajot = palkkaAjotTositteista(tositteet).sort(
    (a, b) => a.pvm.localeCompare(b.pvm) || a.id - b.id,
  );
  const erattomat = erattomatAjot(tositteet);
  const kuukaudet = new Set([
    ...ajot.map((a) => kuukausiPaivasta(a.pvm)),
    ...Object.keys(erillis),
    ...lisakuukaudet,
  ]);
  return [...kuukaudet]
    .sort()
    .reverse()
    .map((kuukausi) => {
      const omat = ajot.filter((a) => kuukausiPaivasta(a.pvm) === kuukausi);
      const henkilot = omat.flatMap((a) => a.palkka.henkilot);
      const merkinta = erillis[kuukausi];
      return {
        kuukausi,
        ajot: omat.map((a) => ({
          tositeId: a.id,
          maksupaiva: a.pvm,
          ...(a.palkka.ilmoitus ? { lahetetty: a.palkka.ilmoitus.lahetetty } : {}),
          maarapaiva: palkkatietoilmoituksenMaarapaiva(a.pvm),
        })),
        ennakonpidatys: henkilot.reduce((s, h) => s + h.tulos.ennakonpidatys, 0) as Cents,
        sava: henkilot.reduce((s, h) => s + h.tulos.sava, 0) as Cents,
        avoinEra: omat.reduce(
          (s, a) => s - (erat.get(a.id) ?? 0) + (erattomat.has(a.id) ? omaVeroSumma(a.palkka) : 0),
          0,
        ) as Cents,
        keskenAjot: omat
          .filter((a) => erattomat.has(a.id))
          .map((a) => ({
            tositeId: a.id,
            maksupaiva: a.pvm,
            lahetetty: a.palkka.ilmoitus !== undefined,
          })),
        ...(merkinta
          ? {
              erillisilmoitusLahetetty: merkinta.pvm,
              ...(merkinta.sava !== undefined ? { erillisilmoitusSava: merkinta.sava } : {}),
            }
          : {}),
        erillisilmoitusMaarapaiva: erillisilmoituksenMaarapaiva(kuukausi),
        omaVeroEraPaiva: omaVeroEraPaiva(kuukausi),
        tyelVelka: saldot.tyel,
        tvrVelka: saldot.tvr,
      };
    });
}

/**
 * Viimeiset 12 päättynyttä kuukautta, joilta "ei palkanmaksua" -ilmoituksen voi antaa: ei
 * palkkatositteita (ei myöskään ilman palkkalaskentaa kirjattuja) eikä lähetettyä ilmoitusta.
 */
export function ilmoituksettomatKuukaudet(
  tositteet: readonly StoredTosite[],
  erillis: Record<string, ErillisMerkinta>,
  tanaan: IsoDate,
): string[] {
  const palkalliset = new Set(
    tositteet
      .filter((t) => t.tyyppi === TositeTyyppi.PALKKA && t.tila >= TositeTila.KIRJANPIDOSSA)
      .map((t) => kuukausiPaivasta(t.pvm)),
  );
  const nyt = Number(tanaan.slice(0, 4)) * 12 + Number(tanaan.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const n = nyt - 1 - i;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  }).filter((k) => !palkalliset.has(k) && erillis[k] === undefined);
}

/** Avoin OmaVero-erä; negatiivinen `avoin` = maksettu liikaa. `tili` = velan oma tili. */
export interface AvoinOmaVeroEra {
  era: number;
  avoin: Cents;
  tili?: number;
}

/**
 * Maksukuukauden palkka-ajojen avoimet erät tileittäin (ennakonpidätys ja sava ovat tavallisesti
 * samalla tilillä, mutta palkkatileissä niille voi valita eri tilit). Tili luetaan ajon
 * vienneistä, joten myöhempi palkkatilien muutos ei vaikuta vanhaan velkaan.
 */
export function avoimetOmaVeroErat(
  tositteet: readonly StoredTosite[],
  kuukausi: string,
): Required<AvoinOmaVeroEra>[] {
  const avoimet = new Map<string, { era: number; tili: number; avoin: number }>();
  const idt = palkkaAjotTositteista(tositteet)
    .filter((a) => kuukausiPaivasta(a.pvm) === kuukausi)
    .map((a) => a.id);
  for (const t of tositteet) {
    if (t.tila < TositeTila.KIRJANPIDOSSA) continue;
    for (const v of t.viennit) {
      if (v.era == null || !idt.includes(v.era)) continue;
      const avain = `${v.era}/${v.tili}`;
      const rivi = avoimet.get(avain) ?? { era: v.era, tili: v.tili, avoin: 0 };
      rivi.avoin += v.kredit - v.debet;
      avoimet.set(avain, rivi);
    }
  }
  return [...avoimet.values()]
    .filter((r) => r.avoin !== 0)
    .sort((a, b) => a.era - b.era)
    .map((r) => ({ ...r, avoin: r.avoin as Cents }));
}

/**
 * OmaVero-maksun viennit: jokainen avoin erä suljetaan omalla rivillään, maksun muu osa (esim.
 * alv) kirjataan OmaVero-tilille ilman erää, ja pankista lähtee koko summa. Heittää, jos summa ei
 * kata avoimia eriä.
 */
export function maksuViennit(p: {
  pvm: IsoDate;
  pankkitili: number;
  summa: Cents;
  erat: readonly AvoinOmaVeroEra[];
  omaVeroTili: number;
}): TositeVienti[] {
  const avoinna = p.erat.reduce((s, e) => s + e.avoin, 0);
  if (!Number.isSafeInteger(p.summa) || p.summa <= 0) {
    throw new PalkkaAjoVirhe('SYOTE', 'Anna maksettu summa.');
  }
  if (p.summa < avoinna) {
    throw new PalkkaAjoVirhe(
      'SYOTE',
      'Maksettu summa on pienempi kuin kuukauden palkoista maksettava osuus.',
    );
  }
  const vienti = (tili: number, netto: number, selite: string, era?: number): TositeVienti => ({
    tili,
    debet: Math.max(netto, 0) as Cents,
    kredit: Math.max(-netto, 0) as Cents,
    pvm: p.pvm,
    alvKoodi: 0,
    alvProsentti: 0,
    selite,
    ...(era !== undefined ? { era } : {}),
  });
  const muut = p.summa - avoinna;
  return [
    ...p.erat
      .filter((e) => e.avoin !== 0)
      .map((e) => vienti(e.tili ?? p.omaVeroTili, e.avoin, 'OmaVero-maksu, palkat', e.era)),
    ...(muut > 0 ? [vienti(p.omaVeroTili, muut, 'OmaVero-maksu, muut verot')] : []),
    vienti(p.pankkitili, -p.summa, 'OmaVero-maksu'),
  ];
}
