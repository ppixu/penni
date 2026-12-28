import { KohdennusValitsin, kohdennusSoluKaytossa } from '@/kohdennukset/KohdennusValitsin';
import { kohdennusSolunTeksti } from '@/kohdennukset/kohdennusTeksti';
import {
  type IsoDate,
  type Kohdennus,
  type Tili,
  TositeTyyppi,
  tilinOletusKohdennus,
} from '@penni/engine';
import type { Cents } from '@penni/euro';
import type { Dispatch } from 'react';
import { AlvValitsin } from './AlvValitsin.js';
import { EuroInput } from './EuroInput.js';
import { TiliValitsin } from './TiliValitsin.js';
import { tilinAlvOletus } from './alvOletus.js';
import { tilienEtusija } from './tilienEtusija.js';
import type { EditoriAction, VientiRivi } from './types.js';
import type { useGridFocus } from './useGridFocus.js';

/** Puhelimella rivi pinotaan: tili ja selite, alla summat ja alv (kohdennus omalla rivillään). */
const PUHELIN_RIVI = 'puhelin:grid puhelin:grid-cols-6';
const PUHELIN_SOLU = {
  Tili: 'puhelin:col-span-3',
  Selite: 'puhelin:col-span-3',
  Kohdennus: 'puhelin:col-span-6',
  Debet: 'puhelin:col-span-2',
  Kredit: 'puhelin:col-span-2',
  ALV: 'puhelin:col-span-2',
} as const;

type Fokus = ReturnType<typeof useGridFocus>;

export function VientiGrid({
  rows,
  chart,
  pvm,
  dispatch,
  fokus,
  onkoAlvVelvollinen,
  tyyppi,
  onLisaaTasaava,
  kohdennukset: ladatut,
}: {
  rows: readonly VientiRivi[];
  chart: readonly Tili[];
  pvm: IsoDate;
  dispatch: Dispatch<EditoriAction>;
  fokus: Fokus;
  /** Kirjanpidon alv-velvollisuus päivälle; puuttuu = velvollinen (tilin alv-oletus käytössä). */
  onkoAlvVelvollinen?: ((pvm: IsoDate) => boolean) | undefined;
  /** Tositteen tyyppi (TositeTyyppi): Tulo-tositteen ensimmäinen rivi kirjataan kreditiin. */
  tyyppi?: number | undefined;
  /** Enter rivin solussa: lisää tasaava rivi ja siirrä fokus sen tilisoluun. */
  onLisaaTasaava: () => void;
  /** Kirjanpidon kohdennukset: Kohdennus-sarake näkyy, kun niitä on ainakin yksi tai jollakin
   *  rivillä on kohdennus tai merkkauksia (esim. tuotu tuntematon id, "Tuntematon (n)").
   *  undefined = ei (vielä) ladattu: rivien kohdennuksia ei näytetä, jottei tunnettu kohdennus
   *  välähdä tuntemattomana. */
  kohdennukset?: readonly Kohdennus[] | undefined;
}) {
  const kohdennukset = ladatut ?? [];
  const kohdennusSarake =
    kohdennukset.length > 0 ||
    (ladatut !== undefined &&
      rows.some((r) => (r.kohdennus ?? 0) !== 0 || (r.merkkaukset?.length ?? 0) > 0));
  const otsikot: (keyof typeof PUHELIN_SOLU)[] = kohdennusSarake
    ? ['Tili', 'Selite', 'Kohdennus', 'Debet', 'Kredit', 'ALV']
    : ['Tili', 'Selite', 'Debet', 'Kredit', 'ALV'];
  /** Ensimmäinen summasarake (Debet), josta oikealle tasataan. */
  const summienAlku = kohdennusSarake ? 3 : 2;

  return (
    <table className="w-full border-collapse text-[12.5px] puhelin:block">
      <colgroup className="puhelin:hidden">
        <col className={kohdennusSarake ? 'w-[28%]' : 'w-[36%]'} />
        <col />
        {kohdennusSarake ? <col className="w-[22%]" /> : null}
        <col className="w-[110px]" />
        <col className="w-[110px]" />
        <col className="w-[64px]" />
      </colgroup>
      <thead className="puhelin:block">
        <tr className={PUHELIN_RIVI}>
          {otsikot.map((h, i) => (
            <th
              key={h}
              scope="col"
              className={`px-[10px] pb-[7px] puhelin:px-[5px] text-[9px] font-semibold uppercase tracking-[0.6px] text-[var(--text-subtle)] ${
                i >= summienAlku ? 'text-right' : 'text-left'
              } ${PUHELIN_SOLU[h]}`}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="puhelin:block">
        {rows.map((r, i) => {
          const nro = i + 1;
          const setDebet = (snt: Cents) => dispatch({ type: 'setDebet', avain: r.avain, snt });
          const setKredit = (snt: Cents) => dispatch({ type: 'setKredit', avain: r.avain, snt });
          const tili = chart.find((t) => t.numero === r.tili);
          // Tulo kirjataan kreditiin (ensimmäinen rivi); muuten puoli, jolla rivillä jo on
          // summa (esim. tasaava rivi), oletuksena debet.
          const summaSolu =
            (i === 0 && tyyppi === TositeTyyppi.TULO) || (r.kreditSnt !== 0 && r.debetSnt === 0)
              ? 'kredit'
              : 'debet';
          const onRiviEnter = (e: React.KeyboardEvent) => {
            // Picker owns Enter while open (cmdk preventDefaults a selection); a row-cell Enter
            // (picker closed → not defaultPrevented) adds the balancing row.
            // ⌘Enter on lomakkeen kirjaus, ei uusi rivi.
            if (e.key === 'Enter' && !e.defaultPrevented && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              onLisaaTasaava();
            }
          };
          return (
            <tr key={r.avain} className={`border-t border-[var(--border)] ${PUHELIN_RIVI}`}>
              <td className={`px-[10px] py-[7px] puhelin:px-[5px] ${PUHELIN_SOLU.Tili}`}>
                <TiliValitsin
                  tilit={chart}
                  arvo={r.tili}
                  ariaLabel={`Tili, rivi ${nro}`}
                  inputRef={fokus.setRef(r.avain, 'tili')}
                  paikkateksti="Hae tili…"
                  // Tasaava rivi = ensimmäisen jälkeinen rivi, jolla on jo summa.
                  etusija={tilienEtusija(tyyppi, i > 0 && (r.debetSnt !== 0 || r.kreditSnt !== 0))}
                  onValitse={(numero) => {
                    const uusi = chart.find((t) => t.numero === numero);
                    // Alv-oletus vain alv-velvolliselle päivälle (Kitsas: tositeviennit.cpp:291).
                    const alv =
                      uusi && (onkoAlvVelvollinen?.(pvm) ?? true)
                        ? tilinAlvOletus(uusi, pvm)
                        : undefined;
                    // Tulostilin oletuskohdennus samalle päivälle kuin KohdennusValitsimen voimassaolo.
                    // Vain tilin vaihtuessa: saman tilin uudelleenvalinta (Enter tili-solussa)
                    // ei saa korvata käsin valittua kohdennusta oletuksella.
                    const kohdennus =
                      numero !== r.tili ? tilinOletusKohdennus(uusi, kohdennukset, pvm) : undefined;
                    dispatch({
                      type: 'setTili',
                      avain: r.avain,
                      tili: numero,
                      ...(alv !== undefined ? { alv } : {}),
                      ...(uusi?.tyyppiKoodi === 'DH' ? { edustus: true } : {}),
                      ...(kohdennus !== undefined ? { kohdennus } : {}),
                    });
                  }}
                  // Kohdennus ohitetaan tässä: kirjaus etenee tilistä suoraan summaan.
                  onAcceptDone={() => fokus.pyyda(r.avain, summaSolu)}
                />
              </td>
              <td className={`px-[10px] py-[7px] puhelin:px-[5px] ${PUHELIN_SOLU.Selite}`}>
                <input
                  type="text"
                  aria-label={`Selite, rivi ${nro}`}
                  ref={fokus.setRef(r.avain, 'selite')}
                  value={r.selite ?? ''}
                  onChange={(e) =>
                    dispatch({ type: 'setRiviSelite', avain: r.avain, selite: e.target.value })
                  }
                  onKeyDown={onRiviEnter}
                  className="w-full bg-transparent outline-none"
                />
              </td>
              {kohdennusSarake ? (
                <td
                  className={`px-[10px] py-[7px] puhelin:px-[5px] ${PUHELIN_SOLU.Kohdennus}`}
                  onKeyDown={onRiviEnter}
                >
                  {kohdennusSoluKaytossa(tili) ? (
                    <KohdennusValitsin
                      kohdennukset={kohdennukset}
                      pvm={pvm}
                      arvo={{
                        ...(r.kohdennus !== undefined ? { kohdennus: r.kohdennus } : {}),
                        ...(r.merkkaukset !== undefined ? { merkkaukset: r.merkkaukset } : {}),
                      }}
                      onMuuta={(arvo) =>
                        dispatch({ type: 'setKohdennus', avain: r.avain, ...arvo })
                      }
                      ariaLabel={`Kohdennus, rivi ${nro}`}
                      inputRef={fokus.setRef(r.avain, 'kohdennus')}
                      onAcceptDone={() => fokus.pyyda(r.avain, summaSolu)}
                    />
                  ) : (
                    // Taseen tilillä solu ei ole muokattava eikä fokusoitava (Kitsas), mutta
                    // tilin vaihdossa säilynyt kohdennus näkyy, jottei se tallennu huomaamatta.
                    <span className="text-[var(--text-subtle)]">
                      {kohdennusSolunTeksti(r.kohdennus, r.merkkaukset, kohdennukset)}
                    </span>
                  )}
                </td>
              ) : null}
              <td
                className={`px-[10px] py-[7px] puhelin:px-[5px] text-right ${PUHELIN_SOLU.Debet}`}
                onKeyDown={onRiviEnter}
              >
                <EuroInput
                  aria-label={`Debet, rivi ${nro}`}
                  arvo={r.debetSnt}
                  onCommit={setDebet}
                  inputRef={fokus.setRef(r.avain, 'debet')}
                />
              </td>
              <td
                className={`px-[10px] py-[7px] puhelin:px-[5px] text-right ${PUHELIN_SOLU.Debet}`}
                onKeyDown={onRiviEnter}
              >
                <EuroInput
                  aria-label={`Kredit, rivi ${nro}`}
                  arvo={r.kreditSnt}
                  onCommit={setKredit}
                  inputRef={fokus.setRef(r.avain, 'kredit')}
                />
              </td>
              <td
                className={`px-[10px] py-[7px] puhelin:px-[5px] text-right ${PUHELIN_SOLU.Debet}`}
                onKeyDown={onRiviEnter}
              >
                <AlvValitsin
                  rivi={nro}
                  alvKoodi={r.alvKoodi}
                  alvProsentti={r.alvProsentti}
                  pvm={pvm}
                  ariaLabel={`ALV, rivi ${nro}`}
                  onValitse={(alvKoodi, alvProsentti) =>
                    dispatch({ type: 'setAlvKoodi', avain: r.avain, alvKoodi, alvProsentti })
                  }
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
