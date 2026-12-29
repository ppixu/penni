import { cn } from '@/lib/utils';
import { usePiilotetutTilit } from '@/tilikartta/PiilotetutTilit';
import { useTiliValinta } from '@/tilikartta/TiliValinta';
import { NAKYMAT, type Nakyma, alkunakyma, tilitNakymassa } from '@/tilikartta/tilinakyma';
import { type Tili, nimi } from '@penni/engine';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from 'cmdk';
import { type Ref, useEffect, useRef, useState } from 'react';
import { osuuArkisanaan } from './arkisanat.js';
import { type ListanPaikka, listanPaikka } from './listanPaikka.js';
import { type Etusija, etusijajarjestys, hakujarjestys } from './tilienEtusija.js';

const TYHJA_TEKSTI: Record<Nakyma, string> = {
  suosikit: 'Ei suosikkitilejä',
  viimeksi: 'Ei viimeksi käytettyjä tilejä',
  kaikki: 'Ei tiliä',
};

/** The display label of the currently-selected account (closed state), or a placeholder. */
function valitunNimi(tilit: readonly Tili[], arvo: number | undefined): string {
  if (arvo === undefined) return '';
  const t = tilit.find((x) => x.numero === arvo);
  return t ? `${t.numero} ${nimi(t)}` : String(arvo);
}

/** Osuuko haku tilin numeroon tai nimeen (osajono, kirjainkoosta riippumatta). */
function tasmaa(teksti: string, haku: string): boolean {
  return teksti.toLowerCase().includes(haku.toLowerCase().trim());
}

/**
 * In-cell account combobox: cmdk Command in a self-positioned dropdown (no Radix popover).
 * Avattaessa (ei kirjoitettua hakua) lista näyttää välilehdet Suosikit / Viimeksi käytetyt /
 * Kaikki kuten tilikartta; kirjoitettu haku etsii aina kaikista tileistä numerolla, nimellä ja
 * arkisanalla (bensa → Polttoaineet).
 * Osumat ovat hakujarjestys-funktion järjestyksessä.
 * Enter ja Tab hyväksyvät haun korostetun osuman, Escape palauttaa valitun tilin.
 */
export function TiliValitsin({
  tilit,
  arvo,
  ariaLabel,
  onValitse,
  inputRef,
  onAcceptDone,
  piilotetut,
  etusija,
  paikkateksti,
}: {
  tilit: readonly Tili[];
  /** Tilikartassa piilotetut tilit (`piilotilit`): eivät näy listalla, paitsi jo valittu tili.
   *  Oletuksena luetaan sovelluksen kontekstista (juurireitti). */
  piilotetut?: ReadonlySet<number> | undefined;
  // Explicit `| undefined` so the grid can pass `arvo={rivi.tili}` (number | undefined)
  // under exactOptionalPropertyTypes without a cast.
  arvo?: number | undefined;
  ariaLabel: string;
  onValitse: (numero: number) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** Called after a selection so the grid can advance focus (e.g. to Debet). Ei Tabilla:
   *  se siirtää fokuksen itse. */
  onAcceptDone?: () => void;
  /** Suosikeissa, viimeksi käytetyissä ja haussa ensin näytettävät tilit; puuttuu = tavallinen
   *  järjestys. */
  etusija?: Etusija | undefined;
  /** Tyhjän kentän vihjeteksti. */
  paikkateksti?: string | undefined;
}) {
  const [auki, setAuki] = useState(false);
  const naytettava = valitunNimi(tilit, arvo);
  const [haku, setHaku] = useState(naytettava);
  // Arvo voi vaihtua ulkopuolelta (kuitin tai ehdotuksen vaihtuessa, tilikartta latautuu):
  // kenttä seuraa sitä ilman remountia, jottei fokus ja kirjoitus katoa kesken muokkauksen.
  const [edellinen, setEdellinen] = useState(naytettava);
  if (naytettava !== edellinen) {
    setEdellinen(naytettava);
    setHaku(naytettava);
  }
  // Fokusoinnin hiiriklikkaus ei saa kumota select():iä (mouseup asettaisi kursorin).
  const juuriFokusoitu = useRef(false);
  const kontekstista = usePiilotetutTilit();
  const piilossa = piilotetut ?? kontekstista;
  const lehdet = tilit.filter(
    (t) => t.otsikkotaso === 0 && (t.numero === arvo || !piilossa.has(t.numero)),
  );
  const { suosikit, kaytto } = useTiliValinta();
  const valilehdet = suosikit.size > 0 || (kaytto?.size ?? 0) > 0;
  const [valittuNakyma, setValittuNakyma] = useState<Nakyma | null>(null);
  const nakyma = valittuNakyma ?? alkunakyma(suosikit.size, kaytto?.size ?? 0);
  // Selaus = ei omaa hakua (tyhjä tai valitun tilin nimi): näytetään välilehden tilit.
  const selaus = haku.trim() === '' || haku === naytettava;
  /** Välilehden tilit; etusija järjestää vain suosikit ja viimeksi käytetyt. */
  function valilehdenTilit(n: Nakyma): Tili[] {
    const lista = tilitNakymassa(lehdet, n, {
      suosikit,
      piilotetut: piilossa,
      kaytto,
      naytaPiilotetut: true, // lehdet on jo suodatettu (valittu tili saa näkyä)
    });
    return n === 'kaikki' ? lista : etusijajarjestys(lista, etusija);
  }
  const arvoksi = (t: Tili) => `${t.numero} ${nimi(t)}`;
  /** Kirjoitetun haun osumat, todennäköisin ensin. */
  const haunOsumat = (h: string) =>
    hakujarjestys(
      lehdet.filter((t) => tasmaa(arvoksi(t), h) || osuuArkisanaan(nimi(t), h)),
      h,
      { etusija, kaytetyt: kaytto },
    );
  const naytettavat = selaus ? valilehdenTilit(valilehdet ? nakyma : 'kaikki') : haunOsumat(haku);
  // Korostettu rivi ohjataan itse: avattaessa korostus on nykyisellä tilillä, jottei Enter
  // vaihda tiliä listan ensimmäiseen (gridissä Enter vain etenee).
  const [korostettu, setKorostettu] = useState('');
  const juuri = useRef<HTMLDivElement>(null);
  const [paikka, setPaikka] = useState<ListanPaikka | null>(null);

  function sijoita() {
    if (!juuri.current) return;
    const uusi = listanPaikka(juuri.current.getBoundingClientRect(), {
      leveys: window.innerWidth,
      korkeus: window.innerHeight,
    });
    // Myös listan oma vieritys tulee tänne: sama paikka ei saa renderöidä uudelleen.
    setPaikka((p) =>
      p &&
      p.left === uusi.left &&
      p.width === uusi.width &&
      p.maxHeight === uusi.maxHeight &&
      p.top === uusi.top &&
      p.bottom === uusi.bottom
        ? p
        : uusi,
    );
  }

  // Avoin lista seuraa kenttäänsä, kun sivu tai paneeli vierii tai ikkunan koko muuttuu.
  const sijoitaRef = useRef(sijoita);
  sijoitaRef.current = sijoita;
  useEffect(() => {
    if (!auki) return;
    const paivita = () => sijoitaRef.current();
    window.addEventListener('scroll', paivita, true);
    window.addEventListener('resize', paivita);
    return () => {
      window.removeEventListener('scroll', paivita, true);
      window.removeEventListener('resize', paivita);
    };
  }, [auki]);

  function valitse(t: Tili) {
    onValitse(t.numero);
    setHaku(arvoksi(t));
    setAuki(false);
  }

  /** Kirjoitetun haun korostettu osuma, jonka Tab hyväksyy; selatessa ei mitään. */
  function haunOsuma(): Tili | undefined {
    if (!auki || selaus) return undefined;
    const t = lehdet.find((x) => arvoksi(x).trim() === korostettu);
    return t && tasmaa(arvoksi(t), haku) ? t : undefined;
  }

  function avaa() {
    sijoita();
    setAuki(true);
    setValittuNakyma(null);
    setKorostettu(naytettava);
  }

  function vaihdaNakyma(n: Nakyma) {
    setValittuNakyma(n);
    setHaku('');
    const ensimmainen = valilehdenTilit(n)[0];
    setKorostettu(ensimmainen ? arvoksi(ensimmainen) : '');
  }

  return (
    <div ref={juuri} className="relative">
      <Command
        // cmdk forces the input's aria-labelledby to its internal <label>, overriding any
        // aria-label on CommandInput. So drive the accessible name via Command's `label`.
        label={ariaLabel}
        // Suodatus ja järjestys tehdään itse (haunOsumat): cmdk järjestäisi DOMin Reactin ohi.
        shouldFilter={false}
        value={korostettu}
        onValueChange={setKorostettu}
        // Let Enter accept the active item; cmdk handles ↑/↓ internally.
        className="block"
      >
        <CommandInput
          ref={inputRef}
          role="combobox"
          aria-label={ariaLabel}
          {...(paikkateksti !== undefined ? { placeholder: paikkateksti } : {})}
          value={haku}
          onValueChange={(v) => {
            setHaku(v);
            sijoita();
            setAuki(true);
          }}
          onFocus={(e) => {
            // Koko teksti valituksi: kirjoitus korvaa nykyisen tilin eikä jatka sen nimeä
            // ("9900 Ennakkoverot2365" ei löytäisi mitään).
            e.currentTarget.select();
            juuriFokusoitu.current = true;
            avaa();
          }}
          onMouseUp={(e) => {
            if (juuriFokusoitu.current) e.preventDefault();
            juuriFokusoitu.current = false;
          }}
          onKeyDown={(e) => {
            juuriFokusoitu.current = false;
            if (e.key === 'Escape' && auki) {
              setHaku(naytettava);
              setAuki(false);
            } else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
              // Ei preventDefaultia: selain siirtää fokuksen valinnan jälkeen kuten muutenkin.
              const osuma = haunOsuma();
              if (osuma) valitse(osuma);
            }
          }}
          onBlur={() => {
            juuriFokusoitu.current = false;
            setAuki(false);
            // Keskeneräinen haku ei jää kenttään: näytetään valittu tili.
            setHaku(naytettava);
          }}
          className="w-full bg-transparent outline-none"
        />
        {auki && (
          // Estä blur ennen klikkauksen osumista: ilman tätä inputin onBlur sulkisi/purkaisi
          // tämän listan mousedownilla ennen kuin click ehtii laueta, eikä CommandItemin
          // onSelect koskaan käynnistyisi hiirellä (vain näppäimistö toimisi).
          <CommandList
            onMouseDown={(e) => e.preventDefault()}
            style={paikka ?? undefined}
            className="fixed z-[5] overflow-auto rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface)] p-1 shadow-[var(--shadow-pop)]"
          >
            {valilehdet && selaus && (
              <div
                role="tablist"
                aria-label="Tilivalikoima"
                className="sticky top-0 z-[1] mb-1 flex gap-[2px] rounded-[7px] bg-[var(--track)] p-[2px]"
              >
                {NAKYMAT.map((n) => (
                  <button
                    key={n.arvo}
                    type="button"
                    role="tab"
                    tabIndex={-1}
                    aria-selected={n.arvo === nakyma}
                    onClick={() => vaihdaNakyma(n.arvo)}
                    className={cn(
                      'flex-1 rounded-[5px] px-2 py-[3px] text-[11.5px] transition-colors',
                      n.arvo === nakyma
                        ? 'bg-[var(--surface)] font-semibold text-[var(--accent)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'font-medium text-[var(--text-muted)]',
                    )}
                  >
                    {n.label}
                  </button>
                ))}
              </div>
            )}
            <CommandEmpty className="px-2 py-1.5 text-[12.5px] text-[var(--text-subtle)]">
              {selaus && valilehdet ? TYHJA_TEKSTI[nakyma] : 'Ei tiliä'}
            </CommandEmpty>
            {naytettavat.map((t) => (
              <CommandItem
                key={t.numero}
                value={arvoksi(t)}
                onSelect={() => {
                  valitse(t);
                  onAcceptDone?.();
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1.5 text-[12.5px]',
                  'data-[selected=true]:bg-[var(--accent-soft)] data-[selected=true]:text-[var(--accent)]',
                )}
              >
                <span className="w-[42px] shrink-0 text-[var(--text-subtle)] tabular-nums">
                  {t.numero}
                </span>
                <span className="min-w-0 break-words">{nimi(t)}</span>
              </CommandItem>
            ))}
          </CommandList>
        )}
      </Command>
    </div>
  );
}
