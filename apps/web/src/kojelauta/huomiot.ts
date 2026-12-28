import { type AlvKausi, type KausiPituus, alvErapaiva, seuraavaAlvKausi } from '@/alv/alvKaudet';
import { type Asetukset, type Tilikausi, onkoAlvVelvollinen } from '@penni/engine';
import { type Cents, Euro, muotoileEuro, muotoilePvm } from '@penni/euro';

export type HuomionTaso = 'virhe' | 'varoitus' | 'vinkki';

export interface Huomio {
  avain: string;
  taso: HuomionTaso;
  otsikko: string;
  teksti: string;
  linkki: { to: string; label: string; search?: { nayta: 'kuitit' } | { raportti: string } };
}

export interface HuomioSyote {
  tanaan: string;
  asetukset: Asetukset;
  /** Tilikaudet nousevassa järjestyksessä. */
  tilikaudet: readonly Tilikausi[];
  kausiKk: KausiPituus;
  /** Viimeinen ilmoitettu alv-päivä (alv/alvKaudet.ts:n viimeisinIlmoitettu). */
  alvIlmoitettuAsti: string | undefined;
  /** Kirjan ensimmäisen kirjatun tositteen päivä. */
  ensimmainenKirjaus?: string | undefined;
  /** Viimeksi lukittu alv-kausi, jonka vero on vielä velkana (alv/maksamatonAlv.ts). */
  maksamatonAlv?: { kausi: AlvKausi; maksettava: Cents } | null | undefined;
  /** Erääntyvän alv-kauden (eraantyvaAlvKausi) maksettava; palautus on negatiivinen. */
  alvMaksettava?: Cents | undefined;
  /** Valitun kauden luonnosten määrä (Kitsas: "Tiliöinti on kesken N tositteessa"). */
  luonnoksia: number;
  /** Valitun kauden ostot ilman kuittia; lukitun kauden kirjatut eivät ole mukana. */
  puuttuviaKuitteja: number;
  /** Taseen puolet valitun kauden lopussa (luokka 1 ja luokka 2, kuten Kitsas). */
  vastaavaa: number;
  vastattavaa: number;
}

/** Päivien määrä a → b (ISO-päivät, UTC). */
function paivia(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const kausivali = (k: { alkaa: string; loppuu: string }) =>
  `${muotoilePvm(k.alkaa)}–${muotoilePvm(k.loppuu)}`;

/**
 * Seuraava ilmoittamaton alv-kausi, jos sen ilmoitus on myöhässä tai erääntyy kahden viikon
 * sisällä (aloitusbrowser.cpp:227-299; Kitsaksessa alle 12 pv).
 */
export function eraantyvaAlvKausi(
  s: Pick<
    HuomioSyote,
    'tanaan' | 'asetukset' | 'tilikaudet' | 'kausiKk' | 'alvIlmoitettuAsti' | 'ensimmainenKirjaus'
  >,
): { kausi: AlvKausi; erapvm: string; jaljella: number } | null {
  const kausi = seuraavaAlvKausi(
    s.alvIlmoitettuAsti,
    s.kausiKk,
    s.asetukset.AlvAlkaa,
    s.tilikaudet,
    s.ensimmainenKirjaus,
  );
  if (!kausi || !onkoAlvVelvollinen(s.asetukset, kausi.alkupvm)) return null;
  const erapvm = alvErapaiva(kausi.loppupvm, s.kausiKk);
  const jaljella = paivia(s.tanaan, erapvm);
  return jaljella <= 14 ? { kausi, erapvm, jaljella } : null;
}

/**
 * Kojelaudan huomiot Kitsaksen aloitussivun vinkkien mukaan (aloitusbrowser.cpp:132-336):
 * tase ei täsmää, alv-ilmoitus myöhässä tai pian erääntymässä, keskeneräiset tositteet,
 * tilikauden päättyminen ja tilinpäätöksen laatiminen. Vakavin ensin.
 */
export function kojelaudanHuomiot(s: HuomioSyote): Huomio[] {
  const tulos: Huomio[] = [];

  // aloitusbrowser.cpp:390-408 — vakava virhe, aina ylimpänä.
  if (s.vastaavaa !== s.vastattavaa) {
    tulos.push({
      avain: 'tase',
      taso: 'virhe',
      otsikko: 'Tase ei ole tasapainossa',
      teksti:
        'Vastaavaa ja vastattavaa eivät ole yhtä suuret, joten kirjauksissa on virhe. Tarkista tase raporteista.',
      linkki: { to: '/raportit', search: { raportti: 'tase' }, label: 'Avaa tase' },
    });
  }

  const alv = eraantyvaAlvKausi(s);
  if (alv) {
    const { kausi, erapvm, jaljella } = alv;
    const vali = `${muotoilePvm(kausi.alkupvm)}–${muotoilePvm(kausi.loppupvm)}`;
    const summa =
      s.alvMaksettava === undefined
        ? ''
        : s.alvMaksettava < 0
          ? ` Palautusta kirjausten mukaan ${muotoileEuro(Euro.abs(s.alvMaksettava))}.`
          : ` Maksettavaa kirjausten mukaan ${muotoileEuro(s.alvMaksettava)}.`;
    const myohassa = jaljella < 0;
    tulos.push({
      avain: 'alv',
      taso: myohassa ? 'varoitus' : 'vinkki',
      otsikko: myohassa ? 'Alv-ilmoitus on myöhässä' : 'Alv-ilmoitus erääntyy pian',
      teksti: `Kauden ${vali} ilmoituksen eräpäivä ${myohassa ? 'oli' : 'on'} ${muotoilePvm(erapvm)}.${summa}`,
      linkki: { to: '/alv', label: 'Avaa alv' },
    });
  }

  // Pennin oma huomio: lukitus ei ilmoita eikä maksa veroa. Eräpäivän jälkeen maksu näkyy
  // tiliotteella, joten muistutus ei jää roikkumaan, vaikka velka kuitattaisiin muualla.
  if (s.maksamatonAlv) {
    const { kausi, maksettava } = s.maksamatonAlv;
    const erapvm = alvErapaiva(kausi.loppupvm, s.kausiKk);
    if (s.tanaan <= erapvm)
      tulos.push({
        avain: 'alvmaksu',
        taso: 'vinkki',
        otsikko: `Ilmoita ja maksa alv ${muotoileEuro(maksettava)}`,
        teksti: `Kauden ${muotoilePvm(kausi.alkupvm)}–${muotoilePvm(kausi.loppupvm)} vero ilmoitetaan ja maksetaan OmaVerossa viimeistään ${muotoilePvm(erapvm)}.`,
        linkki: { to: '/alv', label: 'Avaa luvut' },
      });
  }

  // aloitusbrowser.cpp:132-139 — Pennissä keskeneräinen tosite on luonnos.
  if (s.luonnoksia > 0) {
    tulos.push({
      avain: 'luonnokset',
      taso: 'vinkki',
      otsikko:
        s.luonnoksia === 1
          ? 'Yksi luonnos odottaa kirjausta'
          : `${s.luonnoksia} luonnosta odottaa kirjausta`,
      teksti: 'Luonnos tulee kirjanpitoon ja raportteihin vasta, kun se kirjataan.',
      linkki: { to: '/tarkistettavat', label: 'Näytä luonnokset' },
    });
  }

  // Pennin oma huomio: Kitsaksessa tätä ei ole.
  if (s.puuttuviaKuitteja > 0) {
    tulos.push({
      avain: 'kuitit',
      taso: 'vinkki',
      otsikko:
        s.puuttuviaKuitteja === 1
          ? 'Yksi kuitti puuttuu'
          : `${s.puuttuviaKuitteja} kuittia puuttuu`,
      teksti: `${
        s.puuttuviaKuitteja === 1 ? 'Se löytyy usein' : 'Ne löytyvät usein'
      } sähköpostista. Penni tekee haun valmiiksi.`,
      linkki: { to: '/tarkistettavat', search: { nayta: 'kuitit' }, label: 'Etsi kuitit' },
    });
  }

  // aloitusbrowser.cpp:302-312 — alle 30 pv viimeisen tilikauden loppuun.
  const viimeinen = s.tilikaudet.at(-1);
  if (viimeinen && paivia(s.tanaan, viimeinen.loppuu) < 30) {
    tulos.push({
      avain: 'uusikausi',
      taso: 'vinkki',
      otsikko: 'Tilikausi päättyy pian',
      teksti: `Viimeinen tilikausi päättyy ${muotoilePvm(viimeinen.loppuu)}. Lisää seuraava tilikausi, jotta voit kirjata sen jälkeisiä tapahtumia.`,
      linkki: { to: '/asetukset', label: 'Avaa asetukset' },
    });
  }

  // aloitusbrowser.cpp:315-334 — 2 pv … 5 kk kauden päättymisestä eikä kautta ole lukittu.
  const lukittuAsti = s.asetukset.TilitPaatetty ?? '';
  for (const k of s.tilikaudet) {
    const kulunut = paivia(k.loppuu, s.tanaan);
    if (kulunut > 1 && kulunut < 150 && lukittuAsti < k.loppuu) {
      tulos.push({
        avain: `tilinpaatos-${k.alkaa}`,
        taso: 'vinkki',
        otsikko: `Tilikauden ${kausivali(k)} tilinpäätös odottaa`,
        teksti: 'Kun kauden kaikki kirjaukset on tehty, laadi tilinpäätös ja lukitse kausi.',
        linkki: { to: '/tilinpaatos', label: 'Avaa tilinpäätös' },
      });
    }
  }

  return tulos;
}
