import {
  type Kuittilahde,
  type TasmaysAsetukset,
  kuitinEtaisyys,
  tasmaytaTiliote,
} from './tasmaytaTiliote.js';
import type { TyolistaJaKuitit, TyolistaRivi } from './tyolista.js';

/** Tällä käynnillä kirjattu rivi: `rakennaTyolista` antaa kirjasta löytyneelle aina tunnisteen. */
const onJuuriTehty = (r: TyolistaRivi): boolean =>
  r.tila === 'joKirjattu' && r.kirjattuTunniste === undefined;

/**
 * Tarjoaa jälkikäteen luetut kuitit (kuvat) valmiin työlistan riveille, joilta kuitti puuttuu.
 * Täsmäys on `tasmaytaTiliote` samoine vaiheineen: ensin kaikkien uusien kuittien tarkat summat,
 * sitten nimet. Rivit annetaan sille kuitin päivästä lukien lähin ensin, joten samansuuruisista
 * ostoista kuitin saa oikea, vaikka kuitit tulevat yksi kerrallaan.
 *
 * Käyttäjän valintoihin ei kosketa: rivin tili ja valinta säilyvät, eikä kuitillista tai omalla
 * liitteellä täydennettyä riviä tarjota lainkaan. Jos lähin rivi on tällä käynnillä jo tehty
 * tosite, kuitti jää ilman tapahtumaa: tosite syntyi ilman sitä, eikä se saa kadota näkyvistä.
 *
 * `vainSummalla` = kuvia luetaan yhä: nimellä ei vielä täsmätä, ja kuitti, jonka summa ei täsmää,
 * puuttuu tuloksesta. Jo paikallaan olevat kuitit ohitetaan, joten kaikki luetut kuitit voi antaa
 * joka kerta uudelleen. Ilman muutosta palautuu sama `tyolista`-olio.
 */
export function taydennaTyolista(
  tyolista: TyolistaJaKuitit,
  uudet: readonly Kuittilahde[],
  asetukset: TasmaysAsetukset,
  { vainSummalla = false }: { vainSummalla?: boolean } = {},
): TyolistaJaKuitit {
  let { rivit } = tyolista;
  const ilmanTapahtumaa: Kuittilahde[] = [];
  const paikallaan = new Set(
    [...rivit.flatMap((r) => r.kuitti ?? []), ...tyolista.kuitit].map((k) => k.tiedosto),
  );

  /** Tosi, kun kuitti sai rivin. */
  const sijoita = (kuitti: Kuittilahde, vainTarkka: boolean): boolean => {
    const tarjolla = rivit
      .filter((r) => !r.kuitti && r.tila !== 'valmis')
      .sort((a, b) => kuitinEtaisyys(a.tapahtuma, kuitti) - kuitinEtaisyys(b.tapahtuma, kuitti));
    const { tapahtumat } = tasmaytaTiliote(
      tarjolla.map((r) => r.tapahtuma),
      [kuitti],
      asetukset,
    );
    const i = tapahtumat.findIndex((t) => t.kuitti);
    const rivi = tarjolla[i];
    const tarkka = tapahtumat[i]?.luokka === 'tasmays';
    if (!rivi || onJuuriTehty(rivi) || (vainTarkka && !tarkka)) return false;
    const tila = rivi.tila === 'joKirjattu' ? rivi.tila : tarkka ? 'valmis' : 'nimitasmays';
    rivit = rivit.map((r) => (r === rivi ? { ...r, kuitti, tila } : r));
    return true;
  };

  const tarkattomat = uudet.filter((k) => !paikallaan.has(k.tiedosto) && !sijoita(k, true));
  if (!vainSummalla) for (const k of tarkattomat) if (!sijoita(k, false)) ilmanTapahtumaa.push(k);

  if (rivit === tyolista.rivit && ilmanTapahtumaa.length === 0) return tyolista;
  return { rivit, kuitit: [...tyolista.kuitit, ...ilmanTapahtumaa] };
}
