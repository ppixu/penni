import { useKpClient } from '@/app/KpClientProvider';
import { useInit, useTallennaLiite, useTilitNumeroittain } from '@/app/kysely';
import { mitatoiTallennuksenKyselyt } from '@/editori/useTositeTallennus';
import { useKuitinLuku } from '@/kuitit/useKuitinLuku';
import { type LadattavaLiite, lataaTiedostot } from '@/liitteet/LiitteidenLataus';
import { laskeSha } from '@/liitteet/laskeSha';
import { mimetyyppi } from '@/tasmays/useKirjaaRivit';
import {
  AlvKoodi,
  type Kuitti,
  type ListattuTosite,
  Luonne,
  type StoredTosite,
  type TositeVienti,
  onKirjanpidossa,
  onko,
  onkoAlvVelvollinen,
  summaTasmaa,
  taydennaKuitinAlv,
  tilinAlvOletus,
} from '@penni/engine';
import { type Cents, Euro } from '@penni/euro';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { alvTeksti, rivinSumma } from './arvio.js';

const EI_LOYTYNYT = 'Alv:ta ei löytynyt kuitista, tarkista se.';
const EI_TAYTETTY = 'Alv:ta ei täytetty, tarkista se.';

/** Kuitin summa on eri kuin pankissa: käyttäjä päättää, onko se silti oikea. */
export interface SummaKysymys {
  kuitissa: Cents;
  kirjattu: Cents;
  /** Onko verrattu summa pankkitilin rivi. */
  pankki: boolean;
  lisaaSilti: () => void;
  peruuta: () => void;
}

/** Luetut liitteet, joita ei ole vielä tallennettu. */
interface Luetut {
  liitteet: LadattavaLiite[];
  kuitit: Kuitti[];
  /** Kuitti, jonka summa on sama kuin oston. */
  osuma: Kuitti | undefined;
  /** Osa tiedostoista jäi saamatta (liian suuri, viestiä ei voitu lukea). */
  ongelma: string | null;
}

/** Kuitin alv-kannat, esim. "13,5 %"; tyhjä, jos kuitilla ei ole alv:tä. */
const kuitinKannat = (k: Kuitti) =>
  [...new Set(k.alv.map((e) => e.kanta))]
    .filter((kanta) => kanta > 0)
    .map((kanta) => `${String(kanta).replace('.', ',')} %`)
    .join(', ');

/**
 * Kuitin lisäys puuttuvien kuittien riville: tiedostot luetaan, summaa verrataan ostoon, liite
 * tallennetaan ja luonnoksen alv täytetään kuitista kuten tiliotteen tuonnissa. Kirjatun
 * tositteen ja jo alv:llisen luonnoksen viennit pysyvät ennallaan. Mitään ei tallenneta, jos
 * sivulta poistutaan kesken luvun: rivi jää listalle.
 */
export function useKuitinLisays({
  tosite: t,
  otsikko,
  onViesti,
  onEriSumma,
}: {
  tosite: ListattuTosite;
  otsikko: string;
  onViesti: (viesti: string) => void;
  onEriSumma: (t: ListattuTosite) => void;
}) {
  const client = useKpClient();
  const qc = useQueryClient();
  const { data: init } = useInit();
  const tilit = useTilitNumeroittain();
  const { tallenna } = useTallennaLiite();
  const { tila: luku, lueTulos, vastaaLupaan } = useKuitinLuku();
  const [tyossa, setTyossa] = useState<'Luetaan…' | 'Tallennetaan…' | null>(null);
  const [kysymys, setKysymys] = useState<SummaKysymys | null>(null);
  const [virhe, setVirhe] = useState<string | null>(null);

  async function lisaa(tiedostot: readonly File[]) {
    if (tiedostot.length === 0 || tyossa !== null) return;
    setVirhe(null);
    setKysymys(null);
    setTyossa('Luetaan…');
    try {
      const liitteet: LadattavaLiite[] = [];
      const ongelma = await lataaTiedostot(tiedostot, async (l) => {
        // Pudotetun tiedoston tyyppi voi puuttua.
        const tuntematon = l.tyyppi === 'application/octet-stream';
        liitteet.push(tuntematon ? { ...l, tyyppi: mimetyyppi(l.nimi) } : l);
      });
      if (liitteet.length === 0) return setVirhe(ongelma);
      const kuitit: Kuitti[] = [];
      for (const [i, l] of liitteet.entries()) {
        const tulos = await lueTulos({ id: -1 - i, tyyppi: l.tyyppi, data: l.data });
        if (tulos.ok) kuitit.push(tulos.kuitti);
        else if (tulos.syy === 'peruttu') return;
      }

      const kirjattu = Euro.abs(rivinSumma(t, tilit).summa);
      const osuma = kuitit.find((k) => summaTasmaa(k, kirjattu));
      const luetut: Luetut = { liitteet, kuitit, osuma, ongelma };
      // Valuuttakuitin summa on eri kuin pankin euroissa, joten sitä ei verrata.
      const eri = kuitit.find((k) => k.valuutta === 'EUR' && k.bruttoSumma !== undefined);
      if (osuma || eri?.bruttoSumma === undefined || kirjattu === 0) {
        await tallennaLuetut(luetut);
        return;
      }
      setKysymys({
        kuitissa: eri.bruttoSumma,
        kirjattu,
        pankki: t.viennit.some((v) => onko(tilit.get(v.tili)?.luonne ?? 0, Luonne.PANKKITILI)),
        lisaaSilti: () => {
          setKysymys(null);
          void tallennaLuetut(luetut, true).finally(() => setTyossa(null));
        },
        peruuta: () => setKysymys(null),
      });
    } finally {
      setTyossa(null);
    }
  }

  async function tallennaLuetut({ liitteet, kuitit, osuma, ongelma }: Luetut, eriSumma = false) {
    setTyossa('Tallennetaan…');
    const virheet = ongelma ? [ongelma] : [];
    let tallennettu = 0;
    for (const l of liitteet) {
      try {
        await tallenna({
          tosite: t.id,
          nimi: l.nimi,
          tyyppi: l.tyyppi,
          sha: await laskeSha(l.data),
          luotu: new Date().toISOString(),
          data: l.data,
        });
        tallennettu++;
      } catch {
        virheet.push(`${l.nimi}: Liitteen tallennus epäonnistui.`);
      }
    }
    if (tallennettu === 0) return setVirhe(virheet.join(' '));
    if (eriSumma && !onKirjanpidossa(t.tila)) onEriSumma(t);
    const alv = await kasitteleAlv(kuitit, osuma).catch(() => EI_TAYTETTY);
    onViesti([`Kuitti lisätty: ${otsikko}.`, alv, ...virheet].filter(Boolean).join(' '));
  }

  /** Täyttää luonnoksen alv:n, jos voi; palauttaa sen, mitä käyttäjän on hyvä tietää alv:stä. */
  async function kasitteleAlv(kuitit: readonly Kuitti[], osuma: Kuitti | undefined) {
    if (!init || !onkoAlvVelvollinen(init.asetukset, t.pvm)) return '';
    // Luetaan uudelleen: tosite on voinut muuttua listan näyttämisen jälkeen.
    const nyt = await client.haeTosite(t.id);
    if (!nyt || nyt.viennit.some((v) => v.alvKoodi !== AlvKoodi.EIALV)) return '';
    const ostot = nyt.viennit.filter((v) => v.debet > 0);
    if (ostot.length > 0 && ostot.every(onEdustus)) return '';

    const kirjattu = onKirjanpidossa(nyt.tila);
    if (osuma && !kirjattu && !nyt.rivit?.length) {
      const viennit = taydennaKuitinAlv(nyt.viennit, osuma, [...tilit.values()]);
      if (viennit) {
        await paivita(nyt, viennit);
        return `Alv ${alvTeksti({ ...t, viennit })} täytetty.`;
      }
    }
    const alvillinen = osuma ?? kuitit.find((k) => kuitinKannat(k) !== '');
    const kannat = alvillinen ? kuitinKannat(alvillinen) : '';
    if (kannat)
      return kirjattu
        ? `Kuitissa on alv ${kannat}, jota ei ole kirjattu. Avaa tosite ja tarkista.`
        : EI_TAYTETTY;
    if (alvillinen?.kaanteinenAlv) return EI_TAYTETTY;
    // Kuitti itse kertoo nollakannan, tai tilin ostoissa ei ole vähennettävää alv:tä.
    if (alvillinen && alvillinen.alv.length > 0) return '';
    return ostot.length === 0 || ostot.some(onAlvTilinOsto) ? EI_LOYTYNYT : '';
  }

  /** Edustuskuluista alv:tä ei saa vähentää (AVL 114 §). */
  const onEdustus = (v: TositeVienti) => tilit.get(v.tili)?.tyyppiKoodi === 'DH';
  function onAlvTilinOsto(v: TositeVienti): boolean {
    const tili = tilit.get(v.tili);
    return tili !== undefined && !onEdustus(v) && tilinAlvOletus(tili, v.pvm).alvProsentti > 0;
  }

  async function paivita(tosite: StoredTosite, viennit: TositeVienti[]) {
    const { id, tunniste: _tunniste, ...syote } = tosite;
    await client.paivitaTosite(id, { ...syote, viennit });
    mitatoiTallennuksenKyselyt(qc, id);
  }

  return { lisaa, tyossa, luku, vastaaLupaan, kysymys, virhe, setVirhe };
}
