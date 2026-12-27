import { Button } from '@/components/ui/button';
import { useKopiointi } from '@/lib/useKopiointi';
import { type IsoDate, type StoredTosite, muotoileVeroSumma } from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ValmisMerkki } from './IlmoituksenTila.js';
import { MaksuDialog } from './MaksuDialog.js';
import { type KuukausiYhteenveto, kuukausiTekstina } from './kuukausiyhteenveto.js';

/** Luvut näkyvät OmaVerossa maksukuukautta seuraavan kuun 6. päivänä (sama kuu kuin eräpäivä). */
const nakyyOmaVerossa = (erapaiva: IsoDate): IsoDate => `${erapaiva.slice(0, 7)}-06`;

const LINKKI = 'font-semibold underline';

/**
 * Kuukauden OmaVero-maksu palkoista: ennakonpidätykset ja työnantajan sairausvakuutusmaksu
 * kopiointinappeineen (sama asettelu kuin alv:n OmaVero-täyttöavussa). Erillistä ilmoitusta
 * OmaVeroon ei anneta: luvut tulevat sinne Tulorekisteristä.
 */
export function OmaVeroMaksu({
  yhteenveto,
  viite,
  tanaan,
}: {
  yhteenveto: KuukausiYhteenveto;
  viite: string | undefined;
  tanaan: IsoDate;
}) {
  const {
    kuukausi,
    ennakonpidatys,
    sava,
    avoinEra,
    keskenAjot,
    omaVeroEraPaiva: erapaiva,
  } = yhteenveto;
  const { kopioitu, viesti, kopioi } = useKopiointi<string>();
  const [dialogi, setDialogi] = useState(false);
  const [maksu, setMaksu] = useState<StoredTosite | null>(null);
  const yhteensa = (ennakonpidatys + sava) as Cents;
  const rivit: [nimi: string, arvo: string][] = [
    ['Ennakonpidätykset', muotoileVeroSumma(ennakonpidatys)],
    ['Työnantajan sairausvakuutusmaksu', muotoileVeroSumma(sava)],
    ['Yhteensä', muotoileVeroSumma(yhteensa)],
    ['Eräpäivä', muotoilePvm(erapaiva)],
    ...(viite ? ([['Viite', viite]] as [string, string][]) : []),
  ];

  return (
    <section
      aria-label={`OmaVero ${kuukausiTekstina(kuukausi)}`}
      className="flex max-w-2xl flex-col gap-2"
    >
      <h3 className="text-[13px] font-semibold">Maksu OmaVeroon</h3>
      <table className="w-full border-collapse text-[13px]">
        <tbody>
          {rivit.map(([nimi, arvo]) => (
            <tr key={nimi} className="border-t border-[var(--border-faint)]">
              <td className="py-[5px]">{nimi}</td>
              <td
                className={`py-[5px] text-right font-mono tabular-nums ${nimi === 'Yhteensä' ? 'font-semibold' : ''}`}
              >
                {arvo}
              </td>
              <td className="w-[110px] py-[3px] pl-3 text-right">
                <Button
                  variant="ghost"
                  size="compact"
                  type="button"
                  aria-label={`Kopioi ${nimi}`}
                  onClick={() => void kopioi(nimi, nimi, arvo)}
                >
                  {kopioitu === nimi ? (
                    <span className="text-[var(--positive)]">✓ Kopioitu</span>
                  ) : (
                    'Kopioi'
                  )}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!viite && (
        <p className="text-[12px] text-[var(--text-muted)]">
          OmaVero-viite puuttuu. Lisää se{' '}
          <Link to="/palkat/asetukset" className="font-semibold underline">
            palkka-asetuksiin
          </Link>
          .
        </p>
      )}
      <p className="text-[11.5px] text-[var(--text-subtle)]">
        Luvut näkyvät OmaVerossa {muotoilePvm(nakyyOmaVerossa(erapaiva))}, kun kuukauden ilmoitukset
        on annettu Tulorekisteriin. OmaVeroon ei anneta palkoista omaa ilmoitusta.
      </p>
      {keskenAjot.map((a) => (
        <p key={a.tositeId} role="alert" className="text-[12.5px] text-[var(--danger)]">
          Palkanmaksun {muotoilePvm(a.maksupaiva)} tallennus jäi kesken, joten maksua OmaVeroon ei
          voi vielä kirjata.{' '}
          {a.lahetetty ? (
            <>
              Peru ensin ilmoituksen lähetysmerkintä ja tallenna palkanmaksu uudelleen.{' '}
              <Link to="/palkat/$id" params={{ id: String(a.tositeId) }} className={LINKKI}>
                Avaa palkanmaksu
              </Link>
            </>
          ) : (
            <Link to="/palkat/$id/muokkaa" params={{ id: String(a.tositeId) }} className={LINKKI}>
              Avaa ja tallenna uudelleen
            </Link>
          )}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {avoinEra > 0 ? (
          <>
            {keskenAjot.length === 0 && (
              <Button variant="sec" size="compact" type="button" onClick={() => setDialogi(true)}>
                Kirjaa maksetuksi
              </Button>
            )}
            <span
              className={`text-[12.5px] ${erapaiva < tanaan ? 'font-semibold text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}
            >
              Avoinna {muotoileEuro(avoinEra)}
              {erapaiva < tanaan ? ', eräpäivä on mennyt' : ''}
            </span>
          </>
        ) : avoinEra < 0 ? (
          <span className="text-[12.5px] text-[var(--warning)]">
            Kirjattu maksu on {muotoileEuro(-avoinEra as Cents)} suurempi kuin palkoista maksettava
            summa.
          </span>
        ) : yhteensa > 0 ? (
          <ValmisMerkki>Maksettu</ValmisMerkki>
        ) : (
          <span className="text-[12.5px] text-[var(--text-muted)]">Ei maksettavaa.</span>
        )}
        {maksu && (
          <Link
            to="/tositteet/$id"
            params={{ id: String(maksu.id) }}
            className="text-[12.5px] underline"
          >
            Avaa maksutosite
          </Link>
        )}
      </div>
      <output aria-live="polite" className="text-[12px] text-[var(--text-muted)]">
        {viesti}
      </output>
      {dialogi && (
        <MaksuDialog
          kuukausi={kuukausi}
          avoinna={avoinEra}
          onPeruuta={() => setDialogi(false)}
          onValmis={(tosite) => {
            setMaksu(tosite);
            setDialogi(false);
          }}
        />
      )}
    </section>
  );
}
