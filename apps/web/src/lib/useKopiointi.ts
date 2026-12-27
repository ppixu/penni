import { useEffect, useRef, useState } from 'react';

/**
 * Rivikohtainen kopiointi leikepöydälle: `kopioitu` on viimeksi kopioidun rivin avain kahden
 * sekunnin ajan, `viesti` kerrotaan ruudunlukijalle (aria-live).
 */
export function useKopiointi<Avain>() {
  const [kopioitu, setKopioitu] = useState<Avain | null>(null);
  const [viesti, setViesti] = useState('');
  const ajastin = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (ajastin.current) clearTimeout(ajastin.current);
    },
    [],
  );

  async function kopioi(avain: Avain, nimi: string, arvo: string) {
    try {
      await navigator.clipboard.writeText(arvo);
      setKopioitu(() => avain);
      setViesti(`Kopioitu: ${nimi} ${arvo}`);
      if (ajastin.current) clearTimeout(ajastin.current);
      ajastin.current = setTimeout(() => setKopioitu(null), 2000);
    } catch {
      setKopioitu(null);
      setViesti('Kopiointi ei onnistunut — valitse luku ja kopioi käsin.');
    }
  }

  return { kopioitu, viesti, setViesti, kopioi };
}
