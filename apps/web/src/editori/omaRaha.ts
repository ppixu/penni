import type { Tili } from '@penni/engine';

/**
 * Tili, jolle omalla rahalla maksettu yrityksen meno kirjataan: toiminimessä 2132
 * "Yksityissijoitukset", muilla 2894 "Velat osakkaille ja yhtiömiehille" (Pennin tilikartta,
 * asetukset.json). Nimi tarkistetaan, koska Kitsaksesta tuodussa kirjassa sama numero voi olla
 * muu tili. Undefined = valintaa ei tarjota.
 */
export function omanRahanTili(
  chart: readonly Tili[],
  muoto: string | undefined,
): number | undefined {
  const [numero, nimessa] =
    muoto === 'tmi' ? [2132, /^yksityissijoitukset/i] : [2894, /^velat osakkaille/i];
  return chart.find((t) => t.numero === numero && nimessa.test(t.nimi.fi ?? ''))?.numero;
}
