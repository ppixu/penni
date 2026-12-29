import { useKpClient } from '@/app/KpClientProvider';
import { tositeTyyppiLabel } from '@/lib/tosite';
import { cn } from '@/lib/utils';
import { onkoMac } from '@/navigointi/Historiaeleet';
import { LISTALTA } from '@/tositteet/listanJarjestys';
import { LiiteMerkki } from '@/tositteet/merkit';
import type { Kumppani, Tili } from '@penni/engine';
import { muotoilePvm } from '@penni/euro';
import { Link, useNavigate } from '@tanstack/react-router';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import { RivinSumma } from './RivinSumma.js';
import { alvTeksti, kuittiPuuttuu, vastatilit } from './arvio.js';
import { rivinKumppani } from './kumppani.js';
import { lueListanTila, tallennaListanTila } from './listanTila.js';
import type { KirjattavaRivi, useKirjattavienValinta } from './useKirjattavienValinta.js';

/** Leveällä yksi rivi, puhelimella otsikko ja summa päällekkäin muiden tietojen kanssa. */
const RUUDUKKO =
  'grid grid-cols-[28px_76px_minmax(0,1.4fr)_minmax(0,1fr)_64px_104px_20px] items-start gap-x-3 px-2 puhelin:grid-cols-[28px_minmax(0,1fr)_auto] puhelin:gap-y-[2px]';

const VALINTARUUTU =
  'size-4 rounded-[3px] accent-[var(--accent)] aria-disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';

/** Kohteet, joissa nuolet ja Enter kuuluvat kentälle, valikolle tai dialogille eivätkä listalle. */
const MUU_KOHDE =
  'input:not([type="checkbox"]), textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"], [aria-expanded="true"]';

const riviruudut = (lista: HTMLElement | null) => [
  ...(lista?.querySelectorAll<HTMLInputElement>('input[data-rivi]') ?? []),
];

export function KirjattavatLista({
  lista,
  kumppanit,
}: {
  lista: ReturnType<typeof useKirjattavienValinta>;
  kumppanit: readonly Kumppani[];
}) {
  const { rivit, tilit, vaihda, valitseKaikki, valittuja, valittavia, kirjaa } = lista;
  const client = useKpClient();
  const navigate = useNavigate();
  const juuri = useRef<HTMLUListElement>(null);

  // Luonnoksesta palattaessa fokus ja vieritys samalle riville; kirjatun tilalla on seuraava.
  // Vain avattaessa: myöhemmin fokus on siellä, minne käyttäjä sen vie.
  useEffect(() => {
    const { kohdalla } = lueListanTila(client);
    if (!kohdalla) return;
    const ruudut = riviruudut(juuri.current);
    const kohde =
      ruudut.find((r) => r.dataset.rivi === String(kohdalla.id)) ??
      ruudut[Math.min(kohdalla.paikka, ruudut.length - 1)];
    kohde?.focus({ preventScroll: true });
    kohde?.closest('li')?.scrollIntoView({ block: 'center' });
  }, [client]);

  // Kuuntelija rekisteröidään kerran; viite kirjaa aina tuoreimmat valinnat.
  const kirjaaNyt = useRef(kirjaa);
  kirjaaNyt.current = kirjaa;
  useEffect(() => {
    /** Nuolet toimivat heti sivun avauduttua, ilman että riviä on ensin valittava. */
    function nappain(e: globalThis.KeyboardEvent) {
      if (e.defaultPrevented) return;
      const kohde = e.target instanceof Element ? e.target : null;
      const listalla = kohde !== null && juuri.current?.contains(kohde) === true;
      if (!listalla && kohde?.closest(MUU_KOHDE)) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) void kirjaaNyt.current();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const ruudut = riviruudut(juuri.current);
      if (ruudut.length === 0) return;
      e.preventDefault();
      const nyt = ruudut.findIndex((r) => r.closest('li')?.contains(document.activeElement));
      const uusi =
        nyt < 0
          ? 0
          : Math.min(Math.max(nyt + (e.key === 'ArrowDown' ? 1 : -1), 0), ruudut.length - 1);
      ruudut[uusi]?.focus();
      ruudut[uusi]?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }
    window.addEventListener('keydown', nappain);
    return () => window.removeEventListener('keydown', nappain);
  }, []);

  function avaaEnterilla(e: KeyboardEvent, r: KirjattavaRivi) {
    if (e.key !== 'Enter' || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    void navigate({ ...rivinOsoite(r), state: LISTALTA });
  }

  const kaikki = valittavia > 0 && valittuja === valittavia;
  return (
    <>
      <div
        className={cn(
          RUUDUKKO,
          'pb-[7px] text-[11px] font-semibold text-[var(--text-subtle)] puhelin:grid-cols-[28px_1fr]',
        )}
      >
        <label className="flex items-center gap-3 puhelin:col-span-2">
          <input
            type="checkbox"
            aria-label="Valitse kaikki"
            checked={kaikki}
            disabled={valittavia === 0}
            ref={(el) => {
              if (el) el.indeterminate = valittuja > 0 && !kaikki;
            }}
            onChange={() => valitseKaikki(!kaikki)}
            className={VALINTARUUTU}
          />
          <span aria-hidden className="hidden text-[12.5px] puhelin:inline">
            Valitse kaikki
          </span>
        </label>
        {['Pvm', 'Selite', 'Tili', 'Alv', 'Summa'].map((o) => (
          <span key={o} className={cn('puhelin:hidden', o === 'Summa' && 'text-right')}>
            {o}
          </span>
        ))}
      </div>
      <ul ref={juuri} aria-label="Kirjattavat">
        {rivit.map((r, paikka) => (
          <Rivi
            key={r.tosite.id}
            rivi={r}
            tilit={tilit}
            kumppani={rivinKumppani(r.tosite, kumppanit)}
            onVaihda={() => vaihda(r)}
            onNappain={(e) => avaaEnterilla(e, r)}
            onKohdalla={() => tallennaListanTila(client, { kohdalla: { id: r.tosite.id, paikka } })}
          />
        ))}
      </ul>
      <p className="mt-3 px-2 text-[11.5px] text-[var(--text-subtle)] puhelin:hidden">
        ↑ ↓ siirtää riviä · välilyönti valitsee · Enter avaa · {onkoMac() ? '⌘' : 'Ctrl+'}Enter
        kirjaa valitut
      </p>
    </>
  );
}

/** Laskuluonnos avautuu laskuna, muut tositteena. */
function rivinOsoite({ tosite, arvio }: KirjattavaRivi) {
  const params = { id: String(tosite.id) };
  return arvio.tila === 'estetty' && arvio.lasku
    ? { to: '/myyntilaskut/$id' as const, params }
    : { to: '/tositteet/$id' as const, params };
}

function Rivi({
  rivi,
  tilit,
  kumppani,
  onVaihda,
  onNappain,
  onKohdalla,
}: {
  rivi: KirjattavaRivi;
  tilit: ReadonlyMap<number, Tili>;
  kumppani: string | undefined;
  onVaihda: () => void;
  onNappain: (e: KeyboardEvent) => void;
  onKohdalla: () => void;
}) {
  const { tosite: t, arvio, valittu, virhe } = rivi;
  const otsikko = t.otsikko || tositeTyyppiLabel(t.tyyppi);
  const [tili, ...muutTilit] = vastatilit(t, tilit);
  const syyId = `syy-${t.id}`;
  return (
    <li
      onFocus={onKohdalla}
      className={cn(
        RUUDUKKO,
        'border-t border-[var(--border)] py-[8px] text-[12.5px] tabular-nums focus-within:bg-[var(--accent-soft)] hover:bg-[var(--bg-subtle)] focus-within:hover:bg-[var(--accent-soft)]',
      )}
    >
      {/* Koko vasen reuna on osuma-alue, jotta valinta osuu myös sormella. */}
      <label className="-my-[8px] flex cursor-pointer self-stretch py-[10px] puhelin:row-span-3">
        <input
          type="checkbox"
          data-rivi={t.id}
          aria-label={`Valitse ${otsikko}, ${muotoilePvm(t.pvm)}`}
          aria-describedby={arvio.tila === 'valmis' && !virhe ? undefined : syyId}
          // Estetty rivi pysyy fokusoitavana, jotta nuolet ja Enter toimivat silläkin.
          aria-disabled={arvio.tila === 'estetty' || undefined}
          checked={valittu}
          onChange={onVaihda}
          onKeyDown={onNappain}
          className={VALINTARUUTU}
        />
      </label>
      <span className="text-[var(--text-muted)] puhelin:col-start-2 puhelin:row-start-2">
        {muotoilePvm(t.pvm)}
      </span>
      <div className="min-w-0 puhelin:col-start-2 puhelin:row-start-1">
        <Link
          {...rivinOsoite(rivi)}
          state={LISTALTA}
          className="block truncate font-medium hover:underline puhelin:whitespace-normal"
        >
          {otsikko}
          {kumppani ? (
            <span className="font-normal text-[var(--text-muted)]"> · {kumppani}</span>
          ) : null}
        </Link>
        <Tila id={syyId} rivi={rivi} />
      </div>
      <span
        className="truncate text-[var(--text-muted)] puhelin:col-start-2 puhelin:row-start-3"
        title={[tili, ...muutTilit].join(', ')}
      >
        {tili}
        {muutTilit.length > 0 ? ` + ${muutTilit.length}` : ''}
      </span>
      <span className="text-[var(--text-muted)] puhelin:col-start-3 puhelin:row-start-2 puhelin:text-right">
        {alvTeksti(t)}
      </span>
      <span className="text-right font-medium puhelin:col-start-3 puhelin:row-start-1">
        <RivinSumma tosite={t} tilit={tilit} />
      </span>
      <span className="flex justify-end pt-[2px] puhelin:col-start-3 puhelin:row-start-3">
        <LiiteMerkki liitteita={t.liitteita} odottaaKuittia={kuittiPuuttuu(t, tilit)} />
      </span>
    </li>
  );
}

/** Miksi rivi ei ole valmis, tai miksi kirjaus ei onnistunut. */
function Tila({ id, rivi: { tosite, arvio, virhe } }: { id: string; rivi: KirjattavaRivi }) {
  if (virhe)
    return (
      <span id={id} className="block text-[12px] text-[var(--danger)]">
        {virhe}
      </span>
    );
  if (arvio.tila === 'valmis') return null;
  if (arvio.tila === 'katso')
    return (
      <span id={id} className="block text-[12px] text-[var(--warning)]">
        {arvio.syyt.join(' · ')}
      </span>
    );
  return (
    <span id={id} className="block text-[12px] text-[var(--danger)]">
      {arvio.lasku ? (
        <Link
          to="/myyntilaskut/$id"
          params={{ id: String(tosite.id) }}
          className="text-[var(--accent)] hover:underline"
        >
          {arvio.syy}
        </Link>
      ) : (
        arvio.syy
      )}
    </span>
  );
}
