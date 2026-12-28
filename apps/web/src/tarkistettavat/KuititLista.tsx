import { useInit, useTallennaLiite, useTilitNumeroittain } from '@/app/kysely';
import { buttonVariants } from '@/components/ui/button';
import { onLukittu, tositeTyyppiLabel } from '@/lib/tosite';
import { cn } from '@/lib/utils';
import { type LadattavaLiite, lataaTiedostot } from '@/liitteet/LiitteidenLataus';
import { laskeSha } from '@/liitteet/laskeSha';
import { Segmentit } from '@/tositteet/Aikavalitsin';
import { LISTALTA } from '@/tositteet/listanJarjestys';
import { onkoTyopoyta } from '@/tuonti/silta';
import type { Kumppani, ListattuTosite } from '@penni/engine';
import { muotoilePvm } from '@penni/euro';
import { Link } from '@tanstack/react-router';
import { Mail, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { RivinSumma } from './RivinSumma.js';
import { gmailOsoite, hakusanat } from './kuittihaku.js';
import { kumppaninNimi, rivinKumppani } from './kumppani.js';
import { type Sahkoposti, lueSahkoposti, tallennaSahkoposti } from './sahkoposti.js';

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
}: {
  rivit: readonly ListattuTosite[];
  kumppanit: readonly Kumppani[];
  /** Kerro tulos listan yläpuolella: rivi itse poistuu, kun kuitti on lisätty. */
  onViesti: (viesti: string) => void;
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
}: {
  tosite: ListattuTosite;
  kumppanit: readonly Kumppani[];
  sahkoposti: Sahkoposti;
  lukittu: boolean;
  onViesti: (viesti: string) => void;
}) {
  const tilit = useTilitNumeroittain();
  const { tallenna, tallentaa } = useTallennaLiite();
  const [virhe, setVirhe] = useState<string | null>(null);
  const [kohdalla, setKohdalla] = useState(false);
  const otsikko = t.otsikko || tositeTyyppiLabel(t.tyyppi);
  const kumppani = rivinKumppani(t, kumppanit);
  const sanat = hakusanat({ otsikko: t.otsikko, kumppani: kumppaninNimi(t, kumppanit) });

  async function lisaa(tiedostot: readonly File[]) {
    if (tiedostot.length === 0) return;
    setVirhe(null);
    const tallennaYksi = async (l: LadattavaLiite) => {
      await tallenna({
        tosite: t.id,
        nimi: l.nimi,
        tyyppi: l.tyyppi,
        sha: await laskeSha(l.data),
        luotu: new Date().toISOString(),
        data: l.data,
      });
    };
    const viesti = await lataaTiedostot(tiedostot, tallennaYksi);
    if (viesti) setVirhe(viesti);
    else onViesti(`Kuitti lisätty: ${otsikko}.`);
  }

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
          {sahkoposti === 'gmail' ? (
            <a
              href={gmailOsoite(sanat, t.pvm)}
              // Työpöytäsovellus estää uudet ikkunat ja avaa samaan ikkunaan menevän ulkoisen
              // linkin selaimessa (paa.ts: will-navigate), kuten Tervetuloa-sivulla.
              {...(onkoTyopoyta() ? {} : { target: '_blank', rel: 'noreferrer' })}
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
              tallentaa && 'pointer-events-none opacity-50',
            )}
          >
            <Paperclip className="size-4" aria-hidden />
            {tallentaa ? 'Tallennetaan…' : 'Lisää kuitti'}
            <input
              type="file"
              multiple
              disabled={tallentaa}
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
      {virhe ? (
        <p role="alert" className="col-span-full text-[12px] text-[var(--danger)]">
          {virhe}
        </p>
      ) : null}
    </li>
  );
}
