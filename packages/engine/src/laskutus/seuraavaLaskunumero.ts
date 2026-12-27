/** Laskurin kaksi asetusta; puuttuva on sallittu. */
export interface LaskurinAsetukset {
  LaskuSeuraavaId?: string | undefined;
  LaskuNumerointialkaa?: string | undefined;
}

/** Positiivinen turvallinen kokonaisluku asetuksesta tai laskulta; muu (Infinity, 1.5, 1e30) → undefined. */
function kokonaisluku(arvo: unknown): number | undefined {
  const teksti = String(arvo ?? '').trim();
  if (!/^\d+$/.test(teksti)) return undefined;
  const n = Number(teksti);
  // Myös numeron jälkeinen laskurin arvo on pystyttävä esittämään tarkasti.
  return n > 0 && n < Number.MAX_SAFE_INTEGER ? n : undefined;
}

/**
 * Seuraava laskunumero yhteisestä `LaskuSeuraavaId`-sarjasta (myyntilasku, myynnin hyvityslasku ja
 * maksumuistutus jakavat saman sarjan, tositeroute.cpp:236-265): max(LaskuSeuraavaId,
 * LaskuNumerointialkaa), josta ohitetaan jo käytetyt numerot. Kelvoton laskuri tulkitaan
 * puuttuvaksi. Adapteri kutsuu tätä tallennustransaktiossa ja siirtää samalla laskurin, joten
 * hylätty kirjaus ei polta numeroa eivätkä kaksi prosessia voi saada samaa numeroa.
 */
export function seuraavaVapaaLaskunumero(
  asetukset: LaskurinAsetukset,
  kaytetyt: Iterable<unknown>,
): number {
  const varatut = new Set<number>();
  for (const k of kaytetyt) {
    const n = kokonaisluku(k);
    if (n !== undefined) varatut.add(n);
  }
  let numero = Math.max(
    kokonaisluku(asetukset.LaskuSeuraavaId) ?? 1,
    kokonaisluku(asetukset.LaskuNumerointialkaa) ?? 1,
  );
  while (varatut.has(numero)) numero += 1;
  return numero;
}
