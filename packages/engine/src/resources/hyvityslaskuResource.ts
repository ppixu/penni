import { Maksutapa, TositeTila, TositeTyyppi, onKirjanpidossa } from '../vouchers/enums.js';
import type { IsoDate, TositeVienti } from '../vouchers/types.js';
import { type ResourceEnv, ResourceError, type Storage, type StoredTosite } from './storage.js';
import { tallennaTosite } from './tositeResource.js';

export interface HyvityslaskuSyote {
  alkuperainenTosite: number;
  pvm: IsoDate;
  otsikko?: string;
}

/**
 * Hyvityslasku = alkuperäisen tositteen vientien käänteiskirjaus (kirjattuunpuolet vaihtaen,
 * era säilytetään settauspuolella -> nettouttaa alkuperäisen erän queryErat'ssa). Myyntilaskun
 * (tyyppi 210-219) hyvitys on HYVITYSLASKU(214); ostolaskun (MENO-perhe) hyvitys on
 * MENO(100)-käänteiskirjaus. Täysimääräinen hyvitys (koko tosite). Legacy: laskudialogitehdas.cpp.
 *
 * Hyvitettävä on kirjattu lasku, joka ei itse ole hyvitys (laskulistawidget.cpp:192-196), ja
 * saman laskun voi hyvittää kerran (JOHYVITETTY, tarkistetaan tallennuksen transaktiossa).
 * Poistettu hyvitys ei estä uutta. Maksetunkin laskun voi hyvittää.
 */
export async function tallennaHyvityslasku(
  storage: Storage,
  syote: HyvityslaskuSyote,
  env: ResourceEnv,
): Promise<StoredTosite> {
  const alkup = await storage.getTosite(syote.alkuperainenTosite);
  if (!alkup)
    throw new ResourceError('EITOSITETTA', `Tositetta ${syote.alkuperainenTosite} ei ole`);
  if (!onKirjanpidossa(alkup.tila))
    throw new ResourceError('EIHYVITETTAVAA', 'Vain kirjatun laskun voi hyvittää');
  const myynti = alkup.tyyppi === TositeTyyppi.MYYNTILASKU;
  const osto = alkup.tyyppi >= TositeTyyppi.MENO && alkup.tyyppi < TositeTyyppi.TULO;
  if (
    alkup.tyyppi === TositeTyyppi.HYVITYSLASKU ||
    (osto && alkup.alkuperainenTosite !== undefined)
  )
    throw new ResourceError('EIHYVITETTAVAA', 'Hyvityslaskua ei voi hyvittää');
  if (!myynti && !osto)
    throw new ResourceError('EIHYVITETTAVAA', 'Vain myynti- tai ostolaskun voi hyvittää');
  // Ennakkolaskua ei hyvitetä (laskulistawidget.cpp:192-196): ennakko hyvitetään loppulaskulla.
  if (myynti && alkup.maksutapa === Maksutapa.ENNAKKOLASKU)
    throw new ResourceError('ENNAKKOLASKU', 'Ennakkolaskusta ei voi tehdä hyvityslaskua');
  if (!alkup.viennit.some((v) => v.era != null))
    throw new ResourceError('EIHYVITETTAVAA', 'Hyvitettävällä tositteella ei ole erää');

  const viennit: TositeVienti[] = alkup.viennit.map((v) => ({
    ...v,
    debet: v.kredit,
    kredit: v.debet,
    pvm: syote.pvm,
  }));

  const tyyppi = myynti ? TositeTyyppi.HYVITYSLASKU : TositeTyyppi.MENO;

  // Myynnin hyvityslasku jatkaa myyntilaskujen numerosarjaa ja perii alkuperäisen viitteen
  // (tositeroute.cpp:236-265, laskudialogitehdas.cpp:141-177).
  return tallennaTosite(
    storage,
    {
      pvm: syote.pvm,
      tyyppi,
      tila: TositeTila.KIRJANPIDOSSA,
      sarja: '',
      viennit,
      alkuperainenTosite: syote.alkuperainenTosite,
      ...(myynti && alkup.viite !== undefined ? { viite: alkup.viite } : {}),
      ...(alkup.kumppani !== undefined ? { kumppani: alkup.kumppani } : {}),
      ...(syote.otsikko !== undefined ? { otsikko: syote.otsikko } : {}),
    },
    env,
    { kertaHyvitys: true, ...(myynti ? { laskunumero: { viite: false } } : {}) },
  );
}
