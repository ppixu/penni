import { useKayttaja } from '@/auth/kayttajaKonteksti';
import { Pudotusvalikko } from '@/components/Pudotusvalikko';
import { DemoMerkki, DemoTunnus } from '@/demo/DemoMerkki';
import { DEMO } from '@/demo/tila';
import { cn } from '@/lib/utils';
import { onkoTasmaysSilta } from '@/tasmays/silta';
import { Link, useRouterState } from '@tanstack/react-router';
import {
  BookCheck,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  ListChecks,
  Percent,
  Receipt,
  Settings,
  UserRound,
  X,
} from 'lucide-react';
import type { ComponentType, RefObject } from 'react';
import { KirjanVaihto } from './KirjanVaihto.js';
import { NavigointiNapit } from './NavigointiNapit.js';
import { TilikausiValitsin } from './TilikausiValitsin.js';

/** Osoite, josta kohdan aktiivisuus päätellään: polku ja tositelistan laji-hakuparametri. */
interface Osoite {
  polku: string;
  laji: unknown;
}

interface NavKohta {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Osoitteet, joissa kohta ei ole aktiivinen, vaikka polku täsmää (niillä on oma kohtansa). */
  paitsi?: (o: Osoite) => boolean;
  /** Osoitteet, joissa kohta on aktiivinen, vaikka polku on toinen. */
  myos?: (o: Osoite) => boolean;
}

const alla = (polku: string, juuret: readonly string[]) =>
  juuret.some((j) => polku === j || polku.startsWith(`${j}/`));

const LASKUPOLUT = [
  '/myyntilaskut',
  '/ostolaskut',
  '/toistot',
  '/tuotteet',
  '/vakioviitteet',
  '/kumppanit',
];

/** Laskusivut; laskulista on tositelistan Tulot/Menot-rajaus, johon /myyntilaskut ohjaa. */
const onLaskuissa = ({ polku, laji }: Osoite) =>
  alla(polku, LASKUPOLUT) ||
  (alla(polku, ['/tositteet']) && (laji === 'tulot' || laji === 'menot'));

/** Kuukauden työ. Tiliotteen tuonti vie rivit tarkistettaviin, joten se kuuluu samaan kohtaan. */
const KOJELAUTA: NavKohta = { to: '/', label: 'Kojelauta', icon: LayoutDashboard };
const TARKISTETTAVAT: NavKohta = {
  to: '/tarkistettavat',
  label: 'Tarkistettavat',
  icon: ListChecks,
  myos: (o) => alla(o.polku, ['/tasmays']),
};

/** Kirjanpidon aineisto. */
const AINEISTO: NavKohta[] = [
  { to: '/tositteet', label: 'Tositteet', icon: Receipt, paitsi: onLaskuissa },
  { to: '/myyntilaskut', label: 'Laskut', icon: FileSpreadsheet, myos: onLaskuissa },
];
const PALKAT: NavKohta = { to: '/palkat', label: 'Palkat', icon: UserRound };

/** Mitä kirjanpidosta seuraa: luvut ja verot. */
const TULOKSET: NavKohta[] = [
  { to: '/raportit', label: 'Raportit', icon: FileText },
  { to: '/alv', label: 'ALV', icon: Percent },
];

/** Kerran vuodessa tehtävä tilinpäätös on alhaalla asetusten yläpuolella. */
const TILINPAATOS: NavKohta = { to: '/tilinpaatos', label: 'Tilinpäätös', icon: BookCheck };

/** Kerran säädettävät asiat ovat asetusten takana; kohta näyttää, missä niissä ollaan. */
const ASETUKSET: NavKohta = {
  to: '/asetukset',
  label: 'Asetukset',
  icon: Settings,
  myos: (o) => alla(o.polku, ['/tilikartta', '/tekoaly', '/kohdennukset', '/tietoja']),
};

function Erotin() {
  return <hr className="mx-[5px] my-[5px] border-0 border-t border-[var(--border)]" />;
}

const AKTIIVINEN = cn(
  'bg-[var(--surface)] text-[var(--text)] font-semibold',
  'shadow-[0_0_0_1px_var(--border)]',
);

function NavLinkki({
  kohta: { to, label, icon: Icon, paitsi, myos },
  maara = 0,
  onSiirry,
}: {
  kohta: NavKohta;
  /** Kirjattavien määrä kohdan perässä; nollaa ei näytetä. */
  maara?: number;
  onSiirry: () => void;
}) {
  const polku = useRouterState({ select: (s) => s.location.pathname });
  const laji = useRouterState({ select: (s) => (s.location.search as { laji?: unknown }).laji });
  const poissa = paitsi?.({ polku, laji }) ?? false;
  const mukana = myos?.({ polku, laji }) ?? false;
  return (
    <Link
      // Routes other than '/' arrive in later sub-tiers; `to` is a plain string here so the
      // typed router does not reject not-yet-generated paths. Visual/active behavior is exact.
      to={to}
      onClick={onSiirry}
      className={cn(
        'flex items-center gap-[9px] rounded-[8px] px-[10px] py-[7px] text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--track)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
        'puhelin:py-[9px] puhelin:text-[14px]',
        mukana && AKTIIVINEN,
      )}
      {...(mukana ? { 'aria-current': 'page' as const } : {})}
      activeProps={{ className: AKTIIVINEN }}
      // exact vertaa myös hakuparametrit: poissuljettu alipolku tai laji ei täsmää.
      activeOptions={{ exact: to === '/' || poissa }}
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn(
              'h-4 w-4 shrink-0',
              isActive || mukana ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]',
            )}
          />
          {label}
          {maara > 0 ? (
            <span className="ml-auto rounded-full bg-[var(--accent-soft)] px-[6px] text-[11px] font-semibold tabular-nums text-[var(--accent)]">
              {maara}
              <span className="sr-only"> {maara === 1 ? 'kirjattava' : 'kirjattavaa'}</span>
            </span>
          ) : null}
        </>
      )}
    </Link>
  );
}

export function Sidebar({
  kirjanpito,
  palkat,
  kirjattavia = 0,
  auki,
  onSulje,
  sulkunappi,
}: {
  kirjanpito: string;
  /** Palkanmaksu on käytössä: näytetään Palkat-kohta. */
  palkat: boolean;
  /** Kirjausta odottavien luonnosten määrä valitulla tilikaudella (Tarkistettavat). */
  kirjattavia?: number;
  /** Puhelimen levyisellä näytöllä: palkki on avattu sisällön päälle. */
  auki: boolean;
  onSulje: () => void;
  sulkunappi: RefObject<HTMLButtonElement | null>;
}) {
  const kayttaja = useKayttaja();
  // Täsmäytys lukee tiedostoja levyltä työpöytäsillan kautta — piilossa pelkässä selaimessa
  // (sama ehto kuin itse näkymän suojauksessa, ks. tasmays/silta.ts).
  const tiliote = onkoTasmaysSilta();
  const ryhmat: NavKohta[][] = [
    [KOJELAUTA, TARKISTETTAVAT],
    [...AINEISTO, ...(palkat ? [PALKAT] : [])],
    TULOKSET,
  ];
  return (
    <nav
      id="paavalikko"
      className={cn(
        'print:hidden flex w-[178px] shrink-0 flex-col gap-[3px] border-r border-[var(--border)] bg-[var(--bg-subtle)] px-[11px] py-4',
        'puhelin:fixed puhelin:inset-y-0 puhelin:left-0 puhelin:z-40 puhelin:w-[280px] puhelin:overflow-y-auto puhelin:shadow-[var(--shadow-pop)]',
        !auki && 'puhelin:hidden',
      )}
    >
      <div className="mx-[5px] mb-4 mt-[2px] flex items-center gap-[10px] text-[16px] font-bold tracking-[-0.3px]">
        <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-[7px]">
          {/* Rasteri eikä penni-icon.svg: SVG:n pinotut ekstruusiokerrokset sahaavat reunoja
              näin pienessä koossa. PNG:t on pienennetty apps/desktop/assets/penni-icon.png:stä. */}
          <img
            src="/penni-icon-80.png"
            srcSet="/penni-icon-80.png 2x, /penni-icon-120.png 3x"
            alt=""
            className="absolute left-1/2 top-1/2 h-10 w-10 max-w-none -translate-x-1/2 -translate-y-1/2"
          />
        </span>
        Penni
        {DEMO && <DemoTunnus />}
        <button
          ref={sulkunappi}
          type="button"
          aria-label="Sulje valikko"
          onClick={onSulje}
          className="ml-auto hidden h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text-muted)] hover:bg-[var(--track)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] puhelin:flex"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div className="mx-[3px] -mt-[6px] mb-3">
        <NavigointiNapit />
      </div>
      <TilikausiValitsin />
      <div className="mb-3">
        <Pudotusvalikko nimi="+ Lisää" koko>
          <Link to="/tositteet/uusi" onClick={onSulje}>
            Kuitti tai tosite
          </Link>
          {tiliote && (
            <Link to="/tasmays" onClick={onSulje}>
              Tiliote
            </Link>
          )}
          <Link to="/myyntilaskut/uusi" onClick={onSulje}>
            Lasku asiakkaalle
          </Link>
        </Pudotusvalikko>
      </div>
      {/* Matalassa ikkunassa vain linkit vierivät: kirjan vaihdon valikko on sivupalkkia leveämpi,
          joten se ei saa jäädä vierivän alueen sisään. */}
      <div className="-mx-[3px] flex min-h-0 flex-1 flex-col overflow-y-auto px-[3px] puhelin:flex-none puhelin:overflow-visible">
        {ryhmat.map((kohdat) => (
          <div key={kohdat[0]?.to} className="mb-3 flex flex-col gap-[2px]">
            {kohdat.map((kohta) => (
              <NavLinkki
                key={kohta.to}
                kohta={kohta}
                maara={kohta === TARKISTETTAVAT ? kirjattavia : 0}
                onSiirry={onSulje}
              />
            ))}
          </div>
        ))}
        <div className="mt-auto flex flex-col gap-[3px]">
          <NavLinkki kohta={TILINPAATOS} onSiirry={onSulje} />
          <NavLinkki kohta={ASETUKSET} onSiirry={onSulje} />
          {DEMO && <DemoMerkki />}
        </div>
      </div>
      <Erotin />
      <KirjanVaihto kirjanpito={kirjanpito} />
      {kayttaja && (
        <div className="mt-2 px-[5px] text-[10.5px] text-[var(--text-subtle)]">
          <div className="truncate">{kayttaja.kayttaja.nimi ?? kayttaja.kayttaja.email}</div>
          <button type="button" className="mt-1 underline" onClick={kayttaja.kirjauduUlos}>
            Kirjaudu ulos
          </button>
        </div>
      )}
    </nav>
  );
}
