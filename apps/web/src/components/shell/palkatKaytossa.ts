import { useInit, useTositteet } from '@/app/kysely';
import { type Asetukset, TositeTyyppi } from '@penni/engine';
import { ASETUS } from '@penni/palkat';

/**
 * Asetukset, jotka syntyvät vasta palkanmaksun käytöstä. `palkkatilit` puuttuu tarkoituksella:
 * se tulee tilikarttapohjasta jokaiseen uuteen kirjaan.
 */
const KAYTTOASETUKSET = [
  ASETUS.tyontekijat,
  ASETUS.asetukset,
  ASETUS.taulukot,
  ASETUS.erillisilmoitukset,
] as const;

const TYHJAT: readonly string[] = ['', '[]', '{}'];

export function onPalkkaAsetuksia(asetukset: Asetukset): boolean {
  return KAYTTOASETUKSET.some((avain) => !TYHJAT.includes((asetukset[avain] ?? '').trim()));
}

/** Käytetäänkö kirjassa palkanmaksua: palkka-asetuksia tai palkkatositteita on. */
export function usePalkatKaytossa(): boolean {
  const { data: init } = useInit();
  const asetuksista = init !== undefined && onPalkkaAsetuksia(init.asetukset);
  const { data: tositteet } = useTositteet(
    { tyyppi: TositeTyyppi.PALKKA },
    init !== undefined && !asetuksista,
  );
  return asetuksista || (tositteet?.length ?? 0) > 0;
}
