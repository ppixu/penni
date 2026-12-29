import { lueKuitti } from '@/kuitit/lueKuitti';
import {
  KuitinLukuKonteksti,
  type KuitinLukuRiippuvuudet,
  jonotettuMalli,
  oikeatRiippuvuudet,
} from '@/kuitit/useKuitinLuku';
import {
  type Kuittilahde,
  type TasmaysAsetukset,
  type TyolistaJaKuitit,
  taydennaTyolista,
} from '@penni/engine';
import type { LukemattaJaanyt } from '@penni/luku';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { siivoaIpcVirhe } from './ipcVirhe.js';
import { annaTasmaysSilta } from './silta.js';
import { mimetyyppi } from './useKirjaaRivit.js';

/** Vaiheet, joissa luku odottaa käyttäjän napin painallusta. */
type Odotus = 'tarvitseeLuvan' | 'latausEpaonnistui';

export type KuvienLukuTila =
  | { vaihe: 'lepo' | 'eiGpu' | Odotus }
  | { vaihe: 'ladataanMallia'; osuus: number }
  | { vaihe: 'luetaan'; nro: number; yhteensa: number };

const LEPO: KuvienLukuTila = { vaihe: 'lepo' };
const EI_LUETTU = 'Kuittia ei saatu luettua kuvasta.';

/**
 * Kuittikansion valokuvat ja skannaukset: luetaan yksi kerrallaan samalla paikallisella mallilla
 * kuin tositteen liite, ja luettu kuitti tarjotaan työlistan riveille (`taydennaTyolista`).
 *
 * `aloita` ja `peru` hylkäävät edellisen luvun: sen myöhässä valmistuva tulos ei koske uuteen
 * listaan. `luetut` pysyy tallessa listan ajan, joten kesken luvun uudelleen rakennettu lista
 * (pankkitilin vaihto) saa myös jo luetut kuitit.
 */
export function useKuvakuitit({
  tyolista,
  asetukset,
  tauko,
  onTaydennetty,
}: {
  tyolista: TyolistaJaKuitit;
  asetukset: TasmaysAsetukset;
  /** true = riveihin ei nyt kosketa; luetut kuitit tarjotaan tauon jälkeen. */
  tauko: boolean;
  onTaydennetty: (uusi: TyolistaJaKuitit) => void;
}) {
  const annetut = useContext(KuitinLukuKonteksti);
  const riippuvuudet = useRef(annetut ?? oikeatRiippuvuudet());
  const [tila, setTila] = useState<KuvienLukuTila>(LEPO);
  const [luetut, setLuetut] = useState<readonly Kuittilahde[]>([]);
  /** Lukemisen epäonnistumisen syy tiedostoittain. */
  const [syyt, setSyyt] = useState<ReadonlyMap<string, string>>(new Map());
  const ohjain = useRef<AbortController | null>(null);
  const vastaus = useRef<(() => void) | null>(null);

  const kesken = tila.vaihe === 'ladataanMallia' || tila.vaihe === 'luetaan';

  // Layout-efekti: täydennys lasketaan juuri piirretystä listasta ennen käyttäjän seuraavaa
  // klikkausta, joten kumpikaan ei jyrää toista. Ilman muutosta mitään ei aseteta.
  useLayoutEffect(() => {
    if (tauko || luetut.length === 0) return;
    const uusi = taydennaTyolista(tyolista, luetut, asetukset, { vainSummalla: kesken });
    if (uusi !== tyolista) onTaydennetty(uusi);
  });

  useEffect(() => () => ohjain.current?.abort(), []);

  function peru() {
    ohjain.current?.abort();
    ohjain.current = null;
    vastaus.current = null;
    setTila(LEPO);
    setLuetut([]);
    setSyyt(new Map());
  }

  /** Lukee kuvat taustalla; ilman lupaa malliin luku jää odottamaan `jatka`-kutsua. */
  function aloita(lukematta: readonly LukemattaJaanyt[]) {
    peru();
    const jono = lukematta.filter((l) => l.kuva).map((l) => l.tiedosto);
    if (jono.length === 0) return;
    const oma = new AbortController();
    ohjain.current = oma;
    void lueJono(jono, oma.signal, riippuvuudet.current);
  }

  async function lueJono(jono: readonly string[], signal: AbortSignal, r: KuitinLukuRiippuvuudet) {
    const ymparisto = r.ymparisto();
    /** Perutun luvun odotus ei koskaan ratkea, joten mikään ei jatku sen jälkeen. */
    const odota = (vaihe: Odotus) =>
      new Promise<void>((jatka) => {
        vastaus.current = jatka;
        setTila({ vaihe });
      });
    let malliValmis = false;
    let nro = 1;
    for (const tiedosto of jono) {
      let syy: string | null = null;
      try {
        const data = await annaTasmaysSilta().lueTiedosto(tiedosto);
        for (;;) {
          if (signal.aborted) return;
          let latausKaatui = false;
          const tulos = await lueKuitti(data, mimetyyppi(tiedosto), {
            pdfTeksti: r.pdfTeksti,
            rasteroiPdf: r.rasteroiPdf,
            malli: () => {
              const malli = jonotettuMalli(r.malli(), signal);
              return {
                ...malli,
                lataa: (edistyi) =>
                  malli.lataa(edistyi).catch((virhe: unknown) => {
                    latausKaatui = true;
                    throw virhe;
                  }),
              };
            },
            signal,
            lupa: async () => {
              if (await ymparisto.onkoLupa()) return true;
              if (signal.aborted) return false;
              await odota('tarvitseeLuvan');
              await ymparisto.annaLupa();
              return true;
            },
            vaihe: (v) => {
              if (signal.aborted) return;
              if (v.vaihe === 'luetaan') {
                malliValmis = true;
                setTila({ vaihe: 'luetaan', nro, yhteensa: jono.length });
              } else if (v.vaihe === 'ladataanMallia' && !malliValmis) setTila(v);
            },
          });
          if (signal.aborted) return;
          if (tulos.ok) {
            const luettu = { tiedosto, kuitti: tulos.kuitti };
            setLuetut((nyt) => [...nyt, luettu]);
          } else if (tulos.syy === 'eiGpu') {
            setTila({ vaihe: 'eiGpu' });
            return;
          } else if (latausKaatui) {
            // Sama lataus kaatuisi jokaisella kuvalla: jatketaan vasta käyttäjän pyynnöstä.
            malliValmis = false;
            await odota('latausEpaonnistui');
            continue;
          } else syy = EI_LUETTU;
          break;
        }
      } catch (virhe) {
        if (signal.aborted) return;
        syy = siivoaIpcVirhe(virhe instanceof Error ? virhe.message : String(virhe));
      }
      if (syy !== null) {
        const uusi = syy;
        setSyyt((nyt) => new Map(nyt).set(tiedosto, uusi));
      }
      nro++;
    }
    setTila(LEPO);
  }

  function jatka() {
    const vastaa = vastaus.current;
    vastaus.current = null;
    vastaa?.();
  }

  /** Yhä lukematta olevat tiedostot: luetut pois, epäonnistuneille mallin antama syy. */
  function lukematta(alkuperaiset: readonly LukemattaJaanyt[]): LukemattaJaanyt[] {
    const valmiit = new Set(luetut.map((k) => k.tiedosto));
    return alkuperaiset
      .filter((l) => !valmiit.has(l.tiedosto))
      .map((l) => ({ ...l, syy: syyt.get(l.tiedosto) ?? l.syy }));
  }

  return { tila, aloita, peru, jatka, lukematta };
}
