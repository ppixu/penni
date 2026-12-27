import type { Cents } from '@penni/euro';
import { Maksutapa, TositeTila, TositeTyyppi } from '../vouchers/enums.js';
import { nettoYhteensaCents } from '../vouchers/rivi.js';
import type { TositeRivi } from '../vouchers/types.js';
import { ResourceError, type Storage, type StoredTosite } from './storage.js';

/** Asiakkaan ennakkolaskun avoin (vielä loppulaskulla hyvittämätön) netto yhdellä alv-koodilla ja -kannalla. */
export interface AvoinEnnakko {
  tosite: number; // ennakkolaskun tosite-id (= vähennysrivin `ennakkoTosite`)
  numero?: string;
  alvKoodi: number;
  alvProsentti: number;
  netto: Cents; // ennakkolaskun rivien netto tällä koodilla ja kannalla
  avoin: Cents; // netto − loppulaskujen vähennykset
}

const avain = (tosite: number, alvKoodi: number, alvProsentti: number) =>
  `${tosite}/${alvKoodi}/${alvProsentti}`;

/** Ennakkolaskun alv-koodit yhdellä kannalla, rivijärjestyksessä. */
const ennakonKoodit = (ennakko: StoredTosite, alvProsentti: number): number[] => [
  ...new Set(
    (ennakko.rivit ?? []).filter((r) => r.alvProsentti === alvProsentti).map((r) => r.alvKoodi),
  ),
];

/**
 * Tuotu Kitsas-ennakko: Kitsas avaa 2861-riville toisen erän (rivivientigeneroija.cpp:220-223),
 * joten tositteella on useampi erällinen vienti. Sen avointa ei voi johtaa luotettavasti (spec §6.1).
 */
function onTuotuEnnakko(t: StoredTosite): boolean {
  return t.viennit.filter((v) => v.era != null).length > 1;
}

/**
 * Asiakkaan avoimet ennakot "Hyvitä ennakko" -valintaan (spec §6.1). Pennin ennakkolasku ei avaa
 * toista erää, vaan avoin johdetaan: kirjatun ennakkolaskun rivien netto alv-koodeittain ja kannoittain miinus
 * kirjattujen laskujen vähennysrivit (`ennakkoTosite` = ennakon id, netto negatiivinen). Hyvitetyn
 * (hyvityslasku 214) loppulaskun vähennykset eivät kuluta ennakkoa. Vain `avoin > 0` palautetaan;
 * tuodut Kitsas-ennakot jätetään pois.
 */
export async function haeAvoimetEnnakot(
  storage: Storage,
  kumppani: number,
): Promise<AvoinEnnakko[]> {
  const [laskut, hyvitykset] = await Promise.all([
    storage.listTositteet({ bucket: 'kirjanpidossa', tyyppi: TositeTyyppi.MYYNTILASKU }),
    storage.listTositteet({ bucket: 'kirjanpidossa', tyyppi: TositeTyyppi.HYVITYSLASKU }),
  ]);
  const hyvitetyt = new Set(hyvitykset.map((h) => h.alkuperainenTosite));

  const idlla = new Map(laskut.map((t) => [t.id, t]));
  const vahennetty = new Map<string, number>();
  /** Vanhat vähennykset, joiden koodia ei ole ennakolla: avaimena `${ennakko}/${kanta}`. */
  const koodittomat = new Map<string, number>();
  const lisaa = (summat: Map<string, number>, k: string, summa: number) =>
    summat.set(k, (summat.get(k) ?? 0) + summa);
  for (const t of laskut) {
    if (t.maksutapa === Maksutapa.ENNAKKOLASKU || hyvitetyt.has(t.id)) continue;
    for (const r of t.rivit ?? []) {
      if (r.ennakkoTosite == null) continue;
      const summa = -nettoYhteensaCents(r);
      const ennakko = idlla.get(r.ennakkoTosite);
      if (ennakko && ennakonKoodit(ennakko, r.alvProsentti).includes(r.alvKoodi))
        lisaa(vahennetty, avain(r.ennakkoTosite, r.alvKoodi, r.alvProsentti), summa);
      else lisaa(koodittomat, `${r.ennakkoTosite}/${r.alvProsentti}`, summa);
    }
  }

  const tulos: AvoinEnnakko[] = [];
  for (const t of laskut) {
    if (t.maksutapa !== Maksutapa.ENNAKKOLASKU || t.kumppani !== kumppani) continue;
    if (onTuotuEnnakko(t)) continue;
    const ryhmat = new Map<string, { alvKoodi: number; alvProsentti: number; netto: number }>();
    for (const r of t.rivit ?? []) {
      const { alvKoodi, alvProsentti } = r;
      const k = avain(t.id, alvKoodi, alvProsentti);
      const ryhma = ryhmat.get(k) ?? { alvKoodi, alvProsentti, netto: 0 };
      ryhma.netto += nettoYhteensaCents(r);
      ryhmat.set(k, ryhma);
    }
    for (const [k, { alvKoodi, alvProsentti, netto }] of ryhmat) {
      let avoin = netto - (vahennetty.get(k) ?? 0);
      if (avoin <= 0) continue;
      // Ennakosta poikkeavan koodin vähennys jaetaan kannan ryhmille rivijärjestyksessä,
      // kullekin enintään sen avoin osuus.
      const kanta = `${t.id}/${alvProsentti}`;
      const jaettava = koodittomat.get(kanta) ?? 0;
      if (jaettava > 0) {
        const osuus = Math.min(jaettava, avoin);
        koodittomat.set(kanta, jaettava - osuus);
        avoin -= osuus;
        if (avoin === 0) continue;
      }
      tulos.push({
        tosite: t.id,
        ...(t.numero !== undefined ? { numero: t.numero } : {}),
        alvKoodi,
        alvProsentti,
        netto: netto as Cents,
        avoin: avoin as Cents,
      });
    }
  }
  tulos.sort(
    (a, b) => a.tosite - b.tosite || a.alvProsentti - b.alvProsentti || a.alvKoodi - b.alvKoodi,
  );
  return tulos;
}

/**
 * Loppulaskun ennakon vähennysrivien tarkistus kirjattaessa (spec §6.1), ennen laskunumeron
 * lukemista. Jokaisen `ennakkoTosite`-rivin on viitattava kirjattuun, poistamattomaan
 * ennakkolaskuun samalta asiakkaalta, eikä yhden ennakon (alv-koodeittain ja kannoittain)
 * vähennysten summa tällä laskulla saa ylittää ennakon avointa nettoa. Vähennyksen alv-koodi on
 * ennakon koodi, jotta ennakosta laskettu vero myös peruuntuu: poikkeava koodi korvataan ennakon
 * koodilla, ja jos ennakolla on kannalla useita koodeja, vähennys hylätään. Tuotu Kitsas-ennakko ei ole avoimissa, joten sitä
 * ei voi vähentää. Rikkomus -> `EIENNAKKOA`. Palauttaa laskun rivit korjatuin koodein.
 */
export async function tarkistaEnnakonVahennykset(
  storage: Storage,
  kumppani: number | undefined,
  rivit: readonly TositeRivi[],
): Promise<TositeRivi[]> {
  if (!rivit.some((r) => r.ennakkoTosite != null)) return [...rivit];

  const tulos: TositeRivi[] = [];
  const vahennetty = new Map<string, { tosite: number; alvProsentti: number; summa: number }>();
  for (const r of rivit) {
    if (r.ennakkoTosite == null) {
      tulos.push(r);
      continue;
    }
    const id = r.ennakkoTosite;
    const e = await storage.getTosite(id);
    if (e === null || e.tila === TositeTila.POISTETTU)
      throw new ResourceError('EIENNAKKOA', `Ennakkolaskua ${id} ei löydy`);
    const nimi = e.numero !== undefined ? `Lasku ${e.numero}` : `Tosite ${id}`;
    if (e.tyyppi !== TositeTyyppi.MYYNTILASKU || e.maksutapa !== Maksutapa.ENNAKKOLASKU)
      throw new ResourceError('EIENNAKKOA', `${nimi} ei ole ennakkolasku`);
    if (e.tila < TositeTila.KIRJANPIDOSSA)
      throw new ResourceError('EIENNAKKOA', `${nimi} ei ole kirjattu`);
    if (kumppani === undefined || e.kumppani !== kumppani)
      throw new ResourceError('EIENNAKKOA', `${nimi} on toisen asiakkaan ennakko`);
    const netto = nettoYhteensaCents(r);
    if (netto >= 0)
      throw new ResourceError('EIENNAKKOA', `${nimi}: vähennysrivin summan on oltava negatiivinen`);
    const koodit = ennakonKoodit(e, r.alvProsentti);
    if (koodit.length > 1 && !koodit.includes(r.alvKoodi))
      throw new ResourceError(
        'EIENNAKKOA',
        `${nimi}: vähennysrivin alv-koodi ${r.alvKoodi} ei ole ennakkolaskulla (alv ${r.alvProsentti} %)`,
      );
    const alvKoodi = koodit.includes(r.alvKoodi) ? r.alvKoodi : (koodit[0] ?? r.alvKoodi);
    tulos.push({ ...r, alvKoodi });
    const k = avain(id, alvKoodi, r.alvProsentti);
    const tama = vahennetty.get(k) ?? { tosite: id, alvProsentti: r.alvProsentti, summa: 0 };
    tama.summa -= netto;
    vahennetty.set(k, tama);
  }

  const avoimet = new Map(
    (await haeAvoimetEnnakot(storage, kumppani as number)).map((a) => [
      avain(a.tosite, a.alvKoodi, a.alvProsentti),
      a,
    ]),
  );
  for (const [k, v] of vahennetty) {
    const avoin = avoimet.get(k)?.avoin ?? 0;
    if (v.summa > avoin) {
      const e = await storage.getTosite(v.tosite);
      const nimi = e?.numero !== undefined ? `Lasku ${e.numero}` : `Tosite ${v.tosite}`;
      throw new ResourceError(
        'EIENNAKKOA',
        `${nimi}: ennakkoa on avoinna vain ${(avoin / 100).toFixed(2).replace('.', ',')} € (alv ${v.alvProsentti} %), vähennys on ${(v.summa / 100).toFixed(2).replace('.', ',')} €`,
      );
    }
  }
  return tulos;
}
