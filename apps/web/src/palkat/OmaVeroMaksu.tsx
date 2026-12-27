import { useKpClient } from '@/app/KpClientProvider';
import { Button } from '@/components/ui/button';
import { mitatoiTallennuksenKyselyt } from '@/editori/useTositeTallennus';
import { useKopiointi } from '@/lib/useKopiointi';
import { type IsoDate, ResourceError, muotoileVeroSumma } from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ValmisMerkki } from './IlmoituksenTila.js';
import { KirjattuMaksuLinkki, maksuTekstina } from './KirjattuMaksuLinkki.js';
import { MaksuDialog, virheTeksti } from './MaksuDialog.js';
import {
  type KirjattuMaksu,
  type KohdistettuMaksu,
  type KuukausiYhteenveto,
  kuukausiTekstina,
} from './kuukausiyhteenveto.js';
import { merkitseKirjattuMaksu, peruMaksumerkinta } from './merkitseKirjattuMaksu.js';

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
  kirjatut,
  kohdistetut,
  viite,
  tanaan,
}: {
  yhteenveto: KuukausiYhteenveto;
  /** Kirjanpidossa jo olevat maksut, jotka voivat olla tämän kuukauden maksu. */
  kirjatut: readonly KirjattuMaksu[];
  /** Tämän kuukauden maksuksi merkityt tositteet. */
  kohdistetut: readonly KohdistettuMaksu[];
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
  const client = useKpClient();
  const qc = useQueryClient();
  const [virhe, setVirhe] = useState<string | null>(null);
  const [tyossa, setTyossa] = useState(false);
  const [dialogi, setDialogi] = useState(false);
  const yhteensa = (ennakonpidatys + sava) as Cents;
  const rivit: [nimi: string, arvo: string][] = [
    ['Ennakonpidätykset', muotoileVeroSumma(ennakonpidatys)],
    ['Työnantajan sairausvakuutusmaksu', muotoileVeroSumma(sava)],
    ['Yhteensä', muotoileVeroSumma(yhteensa)],
    ['Eräpäivä', muotoilePvm(erapaiva)],
    ...(viite ? ([['Viite', viite]] as [string, string][]) : []),
  ];

  // Vain täsmäävä maksu viittaa siihen, että kuukausi on jo maksettu; isompi voi olla pelkkä alv.
  const myohassa = erapaiva < tanaan && !kirjatut.some((m) => m.tasmaa);

  async function muutaMaksua(tositeId: number, kysymys: string, muutos: () => Promise<void>) {
    if (!window.confirm(kysymys)) return;
    setTyossa(true);
    setVirhe(null);
    try {
      await muutos();
    } catch (e) {
      setVirhe(
        e instanceof ResourceError && e.code === 'PVMLUKITTU'
          ? 'Maksutosite on lukitulla kaudella, joten sitä ei voi muuttaa.'
          : virheTeksti(e),
      );
    }
    setTyossa(false);
    mitatoiTallennuksenKyselyt(qc, tositeId);
  }

  const merkitseKirjatuksi = (m: KirjattuMaksu) =>
    muutaMaksua(
      m.tosite.id,
      `${maksuTekstina(m)}\n\nMerkitäänkö tämä kuukauden ${kuukausiTekstina(kuukausi)} OmaVero-maksuksi? Palkkojen osuus ${muotoileEuro(avoinEra)} kohdistetaan tositteella tähän kuukauteen. Tilien saldot eivät muutu. Voit perua valinnan myöhemmin tästä samasta kohdasta.`,
      () => merkitseKirjattuMaksu(client, kuukausi, m.tosite.id),
    );

  const peruMerkinta = (m: KohdistettuMaksu) =>
    muutaMaksua(
      m.tosite.id,
      `${maksuTekstina(m)}\n\nPerutaanko merkintä kuukauden ${kuukausiTekstina(kuukausi)} OmaVero-maksuksi? Maksu jää kirjanpitoon, mutta kuukausi näkyy taas maksamattomana. Tilien saldot eivät muutu.`,
      () => peruMaksumerkinta(client, kuukausi, m.tosite.id),
    );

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
        on annettu Tulorekisteriin. OmaVeroon ei anneta palkoista omaa ilmoitusta. Eräpäivä on
        laskettu kuukausittain maksavalle. Jos verokautesi on neljännesvuosi, eräpäivä on
        neljännestä seuraavan toisen kuukauden 12. päivä.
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
      {kirjatut.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-3 text-[12.5px]">
          <p>
            {kirjatut.every((m) => m.luonnos) ? 'Luonnoksissa' : 'Kirjanpidossa'} on jo maksu, joka
            voi olla tämän kuukauden OmaVero-maksu. Tarkista se, ennen kuin kirjaat uuden.
          </p>
          {kirjatut.map((m) => (
            <div key={m.tosite.id} className="flex flex-wrap items-center gap-3">
              <KirjattuMaksuLinkki maksu={m} />
              {m.luonnos && (
                <span className="text-[var(--text-muted)]">
                  Kirjaa luonnos ensin, niin voit merkitä sen kuukauden maksuksi.
                </span>
              )}
              {m.kohdistettu && (
                <Button
                  variant="sec"
                  size="compact"
                  type="button"
                  aria-label={`Maksu on jo kirjattu: ${maksuTekstina(m)}`}
                  disabled={tyossa}
                  onClick={() => void merkitseKirjatuksi(m)}
                >
                  Maksu on jo kirjattu
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {virhe && (
        <p role="alert" className="text-[12.5px] text-[var(--danger)]">
          {virhe}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {avoinEra > 0 ? (
          <>
            {keskenAjot.length === 0 && (
              <Button variant="sec" size="compact" type="button" onClick={() => setDialogi(true)}>
                Kirjaa maksetuksi
              </Button>
            )}
            <span
              className={`text-[12.5px] ${myohassa ? 'font-semibold text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}
            >
              Avoinna {muotoileEuro(avoinEra)}
              {myohassa ? ', eräpäivä on mennyt' : ''}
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
      </div>
      {kohdistetut.map((m) => (
        <div key={m.tosite.id} className="flex flex-wrap items-center gap-3 text-[12.5px]">
          <KirjattuMaksuLinkki maksu={m} />
          <Button
            variant="ghost"
            size="compact"
            type="button"
            aria-label={`Peru maksun merkintä: ${maksuTekstina(m)}`}
            disabled={tyossa}
            onClick={() => void peruMerkinta(m)}
          >
            Peru maksun merkintä
          </Button>
        </div>
      ))}
      <output aria-live="polite" className="text-[12px] text-[var(--text-muted)]">
        {viesti}
      </output>
      {dialogi && (
        <MaksuDialog
          kuukausi={kuukausi}
          avoinna={avoinEra}
          onPeruuta={() => setDialogi(false)}
          onValmis={() => setDialogi(false)}
        />
      )}
    </section>
  );
}
