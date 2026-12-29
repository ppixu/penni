import { useInit, useTilitNumeroittain } from '@/app/kysely';
import { Button, buttonVariants } from '@/components/ui/button';
import { DEMO } from '@/demo/tila';
import { KuitinLukuIlmoitus } from '@/kuitit/KuitinLukuIlmoitus';
import { onLukittu, tositeTyyppiLabel } from '@/lib/tosite';
import { cn } from '@/lib/utils';
import { Segmentit } from '@/tositteet/Aikavalitsin';
import { LISTALTA } from '@/tositteet/listanJarjestys';
import { onkoTyopoyta } from '@/tuonti/silta';
import type { Kumppani, ListattuTosite } from '@penni/engine';
import { muotoileEuro, muotoilePvm } from '@penni/euro';
import { Link } from '@tanstack/react-router';
import { Mail, Paperclip } from 'lucide-react';
import { Suspense, lazy, useState } from 'react';
import { RivinSumma } from './RivinSumma.js';
import { rivinSumma } from './arvio.js';
import { gmailOsoite, hakusanat } from './kuittihaku.js';
import { kumppaninNimi, rivinKumppani } from './kumppani.js';
import { type Sahkoposti, lueSahkoposti, tallennaSahkoposti } from './sahkoposti.js';
import { useKuitinLisays } from './useKuitinLisays.js';

/** Demon yritykset ovat keksittyjä, joten haku näyttää keksityn viestin. Ei mukana muissa koonneissa. */
const DemoSahkoposti = DEMO
  ? lazy(async () => ({ default: (await import('@/demo/DemoSahkoposti')).DemoSahkoposti }))
  : null;

const SAHKOPOSTIT: { arvo: Sahkoposti; label: string }[] = [
  { arvo: 'gmail', label: 'Gmail' },
  { arvo: 'muu', label: 'Muu' },
];

const NAPPI = cn(buttonVariants({ variant: 'sec', size: 'compact' }), 'puhelin:py-2');

/** Ostot, joilta puuttuu kuitti: haku sähköpostista ja kuitin lisäys suoraan riville. */
export function KuititLista({
  rivit,
  kumppanit,
  onViesti,
  onEriSumma,
}: {
  rivit: readonly ListattuTosite[];
  kumppanit: readonly Kumppani[];
  /** Kerro tulos listan yläpuolella: rivi itse poistuu, kun kuitti on lisätty. */
  onViesti: (viesti: string) => void;
  /** Luonnokselle lisättiin kuitti, jonka summa on eri kuin pankissa. */
  onEriSumma: (t: ListattuTosite) => void;
}) {
  const [sahkoposti, setSahkoposti] = useState(lueSahkoposti);
  const { data: init } = useInit();
  const raja = init?.asetukset.TilitPaatetty;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-[var(--text-muted)]">
        <span aria-hidden>Sähköposti</span>
        <Segmentit
          otsikko="Sähköposti"
          vaihtoehdot={SAHKOPOSTIT}
          valittu={sahkoposti}
          onValitse={(s) => {
            setSahkoposti(s);
            tallennaSahkoposti(s);
          }}
        />
        <span>
          Penni ei lue sähköpostiasi:{' '}
          {sahkoposti === 'gmail'
            ? 'haku avautuu Gmailiin, ja lisäät löytyneen kuitin riville.'
            : 'se kopioi hakusanat, ja lisäät löytyneen kuitin riville.'}
        </span>
      </div>
      <ul
        aria-label="Kuitti puuttuu"
        // Rivin ohi pudotettu tiedosto ei saa avautua sovelluksen tilalle.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        {rivit.map((t) => (
          <Rivi
            key={t.id}
            tosite={t}
            kumppanit={kumppanit}
            sahkoposti={sahkoposti}
            lukittu={onLukittu(t, raja)}
            onViesti={onViesti}
            onEriSumma={onEriSumma}
          />
        ))}
      </ul>
    </>
  );
}

function Rivi({
  tosite: t,
  kumppanit,
  sahkoposti,
  lukittu,
  onViesti,
  onEriSumma,
}: {
  tosite: ListattuTosite;
  kumppanit: readonly Kumppani[];
  sahkoposti: Sahkoposti;
  lukittu: boolean;
  onViesti: (viesti: string) => void;
  onEriSumma: (t: ListattuTosite) => void;
}) {
  const tilit = useTilitNumeroittain();
  const [haettu, setHaettu] = useState(false);
  const [kohdalla, setKohdalla] = useState(false);
  const otsikko = t.otsikko || tositeTyyppiLabel(t.tyyppi);
  const kumppani = rivinKumppani(t, kumppanit);
  const myyja = kumppaninNimi(t, kumppanit);
  const sanat = hakusanat({ otsikko: t.otsikko, kumppani: myyja });
  const { lisaa, tyossa, luku, vastaaLupaan, kysymys, virhe, setVirhe } = useKuitinLisays({
    tosite: t,
    otsikko,
    onViesti,
    onEriSumma,
  });

  async function kopioi() {
    const haku = sanat || 'kuitti';
    try {
      await navigator.clipboard.writeText(haku);
      onViesti(`Hakusanat kopioitu: ${haku}. Liitä ne sähköpostisi hakuun.`);
    } catch {
      setVirhe(`Kopiointi ei onnistunut. Hae sanoilla: ${haku}`);
    }
  }

  const hakunappi = (
    <>
      <Mail className="size-4" aria-hidden />
      Etsi sähköpostista
    </>
  );
  return (
    <li
      onDragOver={() => {
        if (!lukittu) setKohdalla(true);
      }}
      onDragLeave={() => setKohdalla(false)}
      onDrop={(e) => {
        e.preventDefault();
        setKohdalla(false);
        if (!lukittu) void lisaa([...e.dataTransfer.files]);
      }}
      className={cn(
        'grid grid-cols-[76px_minmax(0,1fr)_104px_auto] items-center gap-x-3 gap-y-1 border-t border-[var(--border)] px-2 py-[8px] text-[12.5px] tabular-nums puhelin:grid-cols-[minmax(0,1fr)_auto]',
        kohdalla && 'bg-[var(--accent-soft)] outline-2 outline-dashed outline-[var(--accent)]',
      )}
    >
      <span className="text-[var(--text-muted)] puhelin:col-start-1 puhelin:row-start-2">
        {muotoilePvm(t.pvm)}
      </span>
      <Link
        to="/tositteet/$id"
        params={{ id: String(t.id) }}
        state={LISTALTA}
        className="truncate font-medium hover:underline puhelin:col-start-1 puhelin:row-start-1 puhelin:whitespace-normal"
      >
        {otsikko}
        {kumppani ? (
          <span className="font-normal text-[var(--text-muted)]"> · {kumppani}</span>
        ) : null}
      </Link>
      <span className="text-right font-medium puhelin:col-start-2 puhelin:row-start-1">
        <RivinSumma tosite={t} tilit={tilit} />
      </span>
      {lukittu ? (
        <span className="text-[var(--text-muted)] puhelin:col-span-2">
          Kausi on lukittu, joten kuittia ei voi lisätä.
        </span>
      ) : (
        <div className="flex flex-wrap gap-2 puhelin:col-span-2 puhelin:mt-1">
          {DEMO ? (
            <button
              type="button"
              aria-expanded={haettu}
              onClick={() => setHaettu(!haettu)}
              aria-label={`Etsi sähköpostista: ${otsikko}`}
              className={NAPPI}
            >
              {hakunappi}
            </button>
          ) : sahkoposti === 'gmail' ? (
            <a
              href={gmailOsoite(sanat, t.pvm)}
              // Työpöytäsovellus estää uudet ikkunat ja avaa samaan ikkunaan menevän ulkoisen
              // linkin selaimessa (paa.ts: will-navigate), kuten Tervetuloa-sivulla.
              {...(onkoTyopoyta() ? {} : { target: '_blank', rel: 'noreferrer' })}
              onClick={() => setHaettu(true)}
              aria-label={`Etsi sähköpostista: ${otsikko}`}
              className={NAPPI}
            >
              {hakunappi}
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void kopioi()}
              aria-label={`Etsi sähköpostista: ${otsikko}`}
              className={NAPPI}
            >
              {hakunappi}
            </button>
          )}
          <label
            className={cn(
              NAPPI,
              'cursor-pointer focus-within:ring-2 focus-within:ring-[var(--accent)]',
              tyossa && 'pointer-events-none opacity-50',
            )}
          >
            <Paperclip className="size-4" aria-hidden />
            {tyossa ?? 'Lisää kuitti'}
            <input
              type="file"
              multiple
              disabled={tyossa !== null}
              aria-label={`Lisää kuitti: ${otsikko}`}
              className="sr-only"
              onChange={(e) => {
                const tiedostot = [...(e.target.files ?? [])];
                e.target.value = ''; // salli saman tiedoston valinta uudelleen
                void lisaa(tiedostot);
              }}
            />
          </label>
        </div>
      )}
      {luku.vaihe === 'tarvitseeLuvan' || luku.vaihe === 'ladataanMallia' ? (
        <div className="col-span-full">
          <KuitinLukuIlmoitus tila={luku} onLupa={vastaaLupaan} />
        </div>
      ) : null}
      {kysymys ? (
        <div className="col-span-full flex flex-wrap items-center justify-end gap-2 puhelin:justify-start">
          <p role="alert" className="text-[var(--warning)]">
            Kuitin summa on {muotoileEuro(kysymys.kuitissa)},{' '}
            {kysymys.pankki ? 'pankissa' : 'kirjauksessa'} {muotoileEuro(kysymys.kirjattu)}. Onko
            tämä oikea kuitti?
          </p>
          <Button size="compact" variant="sec" type="button" onClick={kysymys.lisaaSilti}>
            Lisää silti
          </Button>
          <Button size="compact" variant="sec" type="button" onClick={kysymys.peruuta}>
            Peruuta
          </Button>
        </div>
      ) : null}
      {DemoSahkoposti && haettu ? (
        <Suspense>
          <DemoSahkoposti
            osto={{ pvm: t.pvm, summa: rivinSumma(t, tilit).summa, myyja: myyja ?? otsikko }}
            kesken={tyossa !== null}
            onLisaa={(tiedosto) => void lisaa([tiedosto])}
          />
        </Suspense>
      ) : haettu && sahkoposti === 'gmail' && !kysymys ? (
        <p className="col-span-full text-right text-[12px] text-[var(--text-muted)] puhelin:text-left">
          Löytyikö? Lataa PDF, tai valitse Gmailissa ⋮ → Lataa viesti, ja pudota tiedosto tähän.
        </p>
      ) : null}
      {virhe ? (
        <p role="alert" className="col-span-full text-[12px] text-[var(--danger)]">
          {virhe}
        </p>
      ) : null}
    </li>
  );
}
