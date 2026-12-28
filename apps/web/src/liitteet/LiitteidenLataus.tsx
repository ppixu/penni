import { Pudotusalue } from '@/components/Pudotusalue';
import { useState } from 'react';

export const LIITE_MAX_TAVUT = 10 * 1024 * 1024;

/** Yhden tiedoston syöte: raakatavut + metatiedot (sha lasketaan kutsujassa). */
export interface LadattavaLiite {
  nimi: string;
  tyyppi: string;
  data: Uint8Array;
}

/**
 * Lukee File-olion tavuiksi. FileReaderilla eikä Blob.arrayBuffer()-metodilla, koska
 * jsdom (testiympäristö) ei toteuta jälkimmäistä — FileReader toimii sekä selaimessa
 * että jsdomissa.
 */
export function lueTavut(tiedosto: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const lukija = new FileReader();
    lukija.onload = () => {
      const tulos = lukija.result;
      if (tulos instanceof ArrayBuffer) {
        resolve(new Uint8Array(tulos));
      } else {
        reject(new Error('Tiedoston luku epäonnistui.'));
      }
    };
    lukija.onerror = () => reject(new Error('Tiedoston luku epäonnistui.'));
    lukija.readAsArrayBuffer(tiedosto);
  });
}

/**
 * Lukee valitut tai pudotetut tiedostot ja antaa ne yksi kerrallaan tallennettavaksi. Yhden virhe
 * ei estä muita. Palauttaa virheviestin tai null.
 */
export async function lataaTiedostot(
  tiedostot: readonly File[],
  onLataa: (l: LadattavaLiite) => Promise<void>,
): Promise<string | null> {
  const virheet: string[] = [];
  for (const tiedosto of tiedostot) {
    if (tiedosto.size > LIITE_MAX_TAVUT) {
      virheet.push(
        tiedostot.length > 1
          ? `${tiedosto.name}: liite on liian suuri (yli 10 Mt).`
          : 'Liite on liian suuri (yli 10 Mt).',
      );
      continue;
    }
    try {
      const data = await lueTavut(tiedosto);
      await onLataa({
        nimi: tiedosto.name,
        tyyppi: tiedosto.type || 'application/octet-stream',
        data,
      });
    } catch {
      virheet.push(
        tiedostot.length > 1
          ? `${tiedosto.name}: liitteen tallennus epäonnistui.`
          : 'Liitteen tallennus epäonnistui.',
      );
    }
  }
  return virheet.length > 0 ? virheet.join(' ') : null;
}

/**
 * Tositteen liitteiden lisäys pudotusalueena (yhteinen Pudotusalue-komponentti). Lista
 * liitteistä avaus- ja poistopainikkeineen on Liitelistassa — liitteet näytetään kerran.
 */
export function LiitteidenLataus({
  onLataa,
  aloitaKuitista = false,
}: {
  onLataa: (l: LadattavaLiite) => Promise<void>;
  /** Tyhjä uusi tosite: iso pudotusalue, joka kertoo Pennin täyttävän tositteen kuitista. */
  aloitaKuitista?: boolean;
}) {
  const [virhe, setVirhe] = useState<string | null>(null);

  async function valitut(tiedostot: File[]) {
    setVirhe(null);
    setVirhe(await lataaTiedostot(tiedostot, onLataa));
  }

  return (
    <section aria-label="liitteiden lataus" className="mt-4 flex flex-col gap-2">
      <Pudotusalue
        otsikko="Lisää liite"
        ohje={
          aloitaKuitista
            ? 'Pudota kuitti tähän tai valitse tiedosto. Penni lukee kuitin ja täyttää tositteen puolestasi.'
            : 'Valitse tai pudota kuitti, lasku tai muu tosite (enintään 10 Mt).'
        }
        korostettu={aloitaKuitista}
        onValitse={(t) => void valitut(t)}
      />
      {virhe ? (
        <p role="alert" className="text-[12.5px] text-[var(--danger)]">
          {virhe}
        </p>
      ) : null}
    </section>
  );
}
