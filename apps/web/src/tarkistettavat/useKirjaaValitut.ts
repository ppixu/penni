import { useKpClient } from '@/app/KpClientProvider';
import { mitatoiTallennuksenKyselyt, tallennusVirhe } from '@/editori/useTositeTallennus';
import { type ListattuTosite, type StoredTosite, TositeTila, onKirjanpidossa } from '@penni/engine';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

/** Kirjauksen tulos: kirjattujen määrä ja epäonnistuneiden syyt tositteen id:llä. */
export interface KirjausAjo {
  kirjattu: number;
  virheet: Map<number, string>;
}

/** Ne kentät, jotka käyttäjä näki rivillä hyväksyessään sen. */
function nahty(t: StoredTosite): string {
  return JSON.stringify([
    t.pvm,
    t.tyyppi,
    t.sarja,
    t.otsikko ?? '',
    t.kumppani ?? 0,
    t.viennit.map((v) => [v.tili, v.debet, v.kredit, v.pvm, v.alvKoodi, v.alvProsentti]),
  ]);
}

/**
 * Kirjaa valitut luonnokset samalla kutsulla kuin tositesivun Kirjaa: tallennettu tosite
 * sellaisenaan, vain tila vaihtuu. Yksi kerrallaan päiväjärjestyksessä, jotta numerot seuraavat
 * päiviä. Yhden virhe ei pysäytä muita. Luonnos luetaan juuri ennen kirjausta: jos tekoäly tai
 * toinen ikkuna on muuttanut sitä listan näyttämisen jälkeen, käyttäjä ei ole hyväksynyt sitä.
 */
export function useKirjaaValitut() {
  const client = useKpClient();
  const qc = useQueryClient();
  const [eteneminen, setEteneminen] = useState<{ valmiina: number; kaikki: number } | null>(null);

  async function kirjaaYksi(rivi: ListattuTosite): Promise<string | null> {
    try {
      const tosite = await client.haeTosite(rivi.id);
      if (!tosite || tosite.tila === TositeTila.POISTETTU) return 'Luonnosta ei enää ole.';
      if (onKirjanpidossa(tosite.tila)) return 'Tosite on jo kirjattu.';
      if (nahty(tosite) !== nahty(rivi))
        return 'Luonnos on muuttunut. Tarkista rivi ja kirjaa uudelleen.';
      // Ilman tunnistetta: moottori antaa numeron.
      const { id, tunniste: _tunniste, ...syote } = tosite;
      await client.paivitaTosite(id, { ...syote, tila: TositeTila.KIRJANPIDOSSA });
      return null;
    } catch (e) {
      return tallennusVirhe(e);
    }
  }

  async function kirjaa(rivit: readonly ListattuTosite[]): Promise<KirjausAjo> {
    const jono = [...rivit].sort((a, b) =>
      a.pvm === b.pvm ? a.id - b.id : a.pvm < b.pvm ? -1 : 1,
    );
    const ajo: KirjausAjo = { kirjattu: 0, virheet: new Map() };
    try {
      for (const [i, rivi] of jono.entries()) {
        setEteneminen({ valmiina: i, kaikki: jono.length });
        const virhe = await kirjaaYksi(rivi);
        if (virhe === null) ajo.kirjattu += 1;
        else ajo.virheet.set(rivi.id, virhe);
      }
    } finally {
      mitatoiTallennuksenKyselyt(qc, ...jono.map((t) => t.id));
      setEteneminen(null);
    }
    return ajo;
  }

  return { kirjaa, eteneminen };
}
