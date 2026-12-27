import { tarkistaRfViite } from '@penni/validator';
import type { Tili } from '../accounts/tili.js';
import { tilinAlvOletus } from '../alv/tilinAlvOletus.js';
import type { Vakioviite } from '../laskutus/vakioviite.js';
import { onkoAlvVelvollinen } from '../resources/context.js';
import type { Asetukset } from '../resources/storage.js';
import type { KirjausEhdotus } from './ehdotaKirjaus.js';
import type { Tilitapahtuma } from './poimiTiliote.js';

/**
 * Viite vertailumuotoon: välilyönnit pois; kelvollisesta RF-viitteestä jää RF-etuliitteen ja
 * kahden tarkistenumeron jälkeinen osa; etunollat pois. Tyhjä viite (tai pelkkiä nollia)
 * palauttaa tyhjän merkkijonon. Kitsas vertaa viitteitä samoin (tuontitulkki.cpp:59-100).
 */
export function normalisoiViite(viite: string): string {
  let s = viite.replace(/\s/g, '');
  if (/^rf/i.test(s) && tarkistaRfViite(s)) s = s.slice(4);
  return s.replace(/^0+/, '');
}

/** Kirjan tiedot, joista vakioviitteen maksun alv ratkeaa. */
export interface VakioviitteenKirja {
  chart: readonly Tili[];
  asetukset: Asetukset;
}

/**
 * Vakioviitteen mukainen kirjausehdotus: saapuvan maksun (`maara > 0`) viite vastaa
 * vakioviitettä → vastatili, kohdennus ja otsikko vakioviitteeltä. Alv on tilin oletus, kun kirja
 * on alv-velvollinen maksupäivänä (`kirja`); muuten veroton. Lähtevät maksut ja tuntemattomat
 * viitteet eivät saa ehdotusta (kutsuja jatkaa historiaan).
 */
export function vakioviiteEhdotus(
  tapahtuma: Tilitapahtuma,
  vakioviitteet: readonly Vakioviite[],
  kirja?: VakioviitteenKirja,
): KirjausEhdotus | undefined {
  if (tapahtuma.maara <= 0 || !tapahtuma.viite) return undefined;
  const viite = normalisoiViite(tapahtuma.viite);
  if (viite === '') return undefined;
  const osuma = vakioviitteet.find((v) => normalisoiViite(v.viite) === viite);
  if (!osuma) return undefined;
  const tili = kirja?.chart.find((t) => t.numero === osuma.tili);
  const alv =
    kirja && tili && onkoAlvVelvollinen(kirja.asetukset, tapahtuma.pvm)
      ? tilinAlvOletus(tili, tapahtuma.pvm)
      : { alvKoodi: 0, alvProsentti: 0 };
  const e: KirjausEhdotus = {
    tili: osuma.tili,
    ...alv,
    otsikko: osuma.otsikko,
    peruste: 'vakioviite',
  };
  if (osuma.kohdennus !== undefined) e.kohdennus = osuma.kohdennus;
  return e;
}
