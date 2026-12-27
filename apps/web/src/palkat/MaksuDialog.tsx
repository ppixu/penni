import { useKpClient } from '@/app/KpClientProvider';
import { useInit, useTositteet } from '@/app/kysely';
import { Button } from '@/components/ui/button';
import { EuroInput } from '@/editori/EuroInput';
import { oletusPankkitili, pankkitilit } from '@/editori/oletusPankkitili';
import { mitatoiTallennuksenKyselyt } from '@/editori/useTositeTallennus';
import { paikallinenTanaan } from '@/lib/tanaan';
import { KENTTA_LUOKKA, LABEL_LUOKKA } from '@/palkat/lomakeLuokat';
import {
  type IsoDate,
  ResourceError,
  type StoredTosite,
  TositeTila,
  TositeTyyppi,
  lataaKartta,
  onkoPvmValidi,
  nimi as tiliNimi,
} from '@penni/engine';
import { type Cents, muotoileEuro } from '@penni/euro';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { KirjattuMaksuLinkki } from './KirjattuMaksuLinkki.js';
import {
  type KirjattuMaksu,
  avoimetOmaVeroErat,
  kirjatutMaksut,
  kuukausiTekstina,
  maksuViennit,
} from './kuukausiyhteenveto.js';
import { PalkkaAjoVirhe } from './palkkaAjoTiedot.js';
import { usePalkatAsetukset } from './usePalkatAsetukset.js';

const KAIKKI_KIRJATUT = {};

export function virheTeksti(e: unknown): string {
  if (e instanceof PalkkaAjoVirhe) return e.message;
  if (e instanceof ResourceError && e.code === 'PVMLUKITTU')
    return 'Tilikausi on lukittu tälle päivälle.';
  if (e instanceof ResourceError && e.code === 'EITILIKAUTTA')
    return 'Maksupäivälle ei ole tilikautta.';
  return e instanceof Error && e.message
    ? `Kirjaus epäonnistui: ${e.message}`
    : 'Kirjaus epäonnistui.';
}

/**
 * "Kirjaa maksetuksi": OmaVeroon maksettu summa omaksi tositteekseen. Summa voi olla palkkojen
 * osuutta suurempi, koska samalla siirrolla maksetaan usein myös alv; loppuosa kirjataan
 * OmaVero-tilille ilman erää (`maksuViennit`). Avoimet erät luetaan kirjasta kirjaushetkellä,
 * joten vanhentunut näkymä ei kirjaa maksua kahteen kertaan. Jos kirjanpidossa tai luonnoksissa on
 * jo maksu, joka kattaa avoimen summan (`kirjatutMaksut`), kirjaus pysähtyy ja käyttäjä tarkistaa sen ensin.
 */
export function MaksuDialog({
  kuukausi,
  avoinna,
  onPeruuta,
  onValmis,
}: {
  kuukausi: string;
  /** Näkymässä oleva avoin summa: summakentän oletus. */
  avoinna: Cents;
  onPeruuta: () => void;
  onValmis: () => void;
}) {
  const client = useKpClient();
  const qc = useQueryClient();
  const { data: init } = useInit();
  const { data: tositteet } = useTositteet(KAIKKI_KIRJATUT);
  const { palkkatiliLuonnos } = usePalkatAsetukset();
  const chart = useMemo(() => (init ? lataaKartta(init.tilit) : []), [init]);
  const oletustili = palkkatiliLuonnos.MP ?? oletusPankkitili(chart, tositteet ?? []);
  const pankit = pankkitilit(chart);
  // Palkkojen maksutili on valittavissa, vaikka se ei olisi luonteeltaan pankkitili.
  const oma = chart.find((t) => t.numero === oletustili);
  const vaihdot = oma && !pankit.includes(oma) ? [oma, ...pankit] : pankit;

  const [pvm, setPvm] = useState<string>(paikallinenTanaan);
  const [valittuTili, setValittuTili] = useState<number | undefined>(undefined);
  const [summa, setSumma] = useState<Cents>(avoinna);
  const [summaVirheellinen, setSummaVirheellinen] = useState(false);
  const [virhe, setVirhe] = useState<string | null>(null);
  const [kirjaa, setKirjaa] = useState(false);
  const [loydetyt, setLoydetyt] = useState<readonly KirjattuMaksu[]>([]);

  const pankkitili = valittuTili ?? oma?.numero ?? vaihdot[0]?.numero;
  const omaVeroTili =
    palkkatiliLuonnos.EP ?? avoimetOmaVeroErat(tositteet ?? [], kuukausi)[0]?.tili;
  const omaVeroNimi = chart.find((t) => t.numero === omaVeroTili);
  const muut = (summa - avoinna) as Cents;

  async function laheta(silti = false) {
    setVirhe(null);
    setLoydetyt([]);
    if (!onkoPvmValidi(pvm)) return setVirhe('Anna maksupäivä.');
    if (summaVirheellinen) return setVirhe('Tarkista maksettu summa.');
    if (pankkitili === undefined) return setVirhe('Valitse maksutili.');
    if (omaVeroTili === undefined) {
      return setVirhe('OmaVero-tiliä ei löydy. Tarkista palkkatilit palkka-asetuksista.');
    }
    setKirjaa(true);
    let tosite: StoredTosite;
    try {
      const tuoreet = await client.listaaTositteet({});
      const erat = avoimetOmaVeroErat(tuoreet, kuukausi);
      if (erat.reduce((s, e) => s + e.avoin, 0) !== avoinna) {
        throw new PalkkaAjoVirhe(
          'SYOTE',
          'Kuukauden avoin summa on muuttunut. Sulje ikkuna ja tarkista tilanne ennen kirjaamista.',
        );
      }
      const maksut = silti
        ? []
        : kirjatutMaksut(tuoreet, kuukausi, await client.listaaTositteet({ bucket: 'luonnos' }));
      if (maksut.length > 0) {
        setLoydetyt(maksut);
        setKirjaa(false);
        return;
      }
      tosite = await client.luoTosite({
        pvm: pvm as IsoDate,
        tyyppi: TositeTyyppi.SIIRTO,
        tila: TositeTila.KIRJANPIDOSSA,
        sarja: '',
        otsikko: `OmaVero-maksu, palkat ${kuukausiTekstina(kuukausi)}`,
        viennit: maksuViennit({ pvm: pvm as IsoDate, pankkitili, summa, erat, omaVeroTili }),
      });
    } catch (e) {
      setVirhe(virheTeksti(e));
      setKirjaa(false);
      return;
    }
    mitatoiTallennuksenKyselyt(qc, tosite.id);
    onValmis();
  }

  function sulje() {
    // Virheen tai löytyneen maksun jälkeen näkymä voi olla vanhentunut: haetaan tositteet uudelleen.
    if (virhe !== null || loydetyt.length > 0)
      void qc.invalidateQueries({ queryKey: ['tositteet'] });
    onPeruuta();
  }

  const otsikko = `Kirjaa OmaVero-maksu ${kuukausiTekstina(kuukausi)}`;
  return (
    <div
      // biome-ignore lint/a11y/useSemanticElements: peittävä modaali vaatii oman overlay-<div>:n; natiivi <dialog> ei tyylity näin
      role="dialog"
      aria-modal="true"
      aria-label={otsikko}
      className="fixed inset-0 z-10 flex items-center justify-center bg-black/30 p-4 print:hidden"
    >
      <div className="max-h-full w-[440px] overflow-y-auto rounded-[var(--radius-panel)] bg-[var(--surface)] p-5 shadow-[var(--shadow-pop)]">
        <h2 className="mb-1 text-[15px] font-[650]">{otsikko}</h2>
        <p className="mb-3 text-[12.5px] text-[var(--text-muted)]">
          Penni kirjaa jo tehdyn maksun kirjanpitoon. Rahaa ei siirretä.
        </p>
        <p className="mb-4 text-[12.5px] text-[var(--warning)]">
          Kirjaa maksu vain kerran: joko tässä tai tiliotteelta, ei molemmissa.
        </p>
        <div className="flex flex-col gap-3">
          <label className={LABEL_LUOKKA}>
            Maksupäivä
            <input
              type="date"
              aria-label="Maksupäivä"
              value={pvm}
              onChange={(e) => setPvm(e.target.value)}
              className={`${KENTTA_LUOKKA} tabular-nums`}
            />
          </label>
          <label className={LABEL_LUOKKA}>
            Maksutili
            <select
              aria-label="Maksutili"
              value={pankkitili ?? ''}
              onChange={(e) => setValittuTili(Number(e.target.value))}
              className={KENTTA_LUOKKA}
            >
              {vaihdot.map((t) => (
                <option key={t.numero} value={t.numero}>
                  {t.numero} {tiliNimi(t)}
                </option>
              ))}
            </select>
          </label>
          <div className={LABEL_LUOKKA}>
            Maksettu summa
            <EuroInput
              arvo={summa}
              onCommit={setSumma}
              onVirheMuuttui={setSummaVirheellinen}
              aria-label="Maksettu summa"
              className={`${KENTTA_LUOKKA} text-right tabular-nums`}
            />
          </div>
          <p className="text-[12px] text-[var(--text-muted)]">
            Palkoista maksettavaa on {muotoileEuro(avoinna)}. Jos maksoit samalla muita veroja,
            esimerkiksi arvonlisäveroa, anna koko maksettu summa.
            {muut > 0 && omaVeroTili !== undefined
              ? ` Loput ${muotoileEuro(muut)} kirjataan tilille ${omaVeroTili}${omaVeroNimi ? ` ${tiliNimi(omaVeroNimi)}` : ''}.`
              : ''}
          </p>
          {loydetyt.length > 0 && (
            <div role="alert" className="flex flex-col gap-2 text-[12.5px] text-[var(--text)]">
              <p>
                Maksua ei kirjattu:{' '}
                {loydetyt.every((m) => m.luonnos) ? 'luonnoksissa' : 'kirjanpidossa'} on jo maksu,
                joka kattaa avoimen summan.
              </p>
              <ul className="flex flex-col gap-1">
                {loydetyt.map((m) => (
                  <li key={m.tosite.id}>
                    <KirjattuMaksuLinkki maksu={m} />
                  </li>
                ))}
              </ul>
              <p>
                {loydetyt.some((m) => m.kohdistettu)
                  ? 'Jos se on tämä maksu, sulje ikkuna ja valitse Maksu on jo kirjattu. '
                  : 'Jos se on tämä maksu, älä kirjaa sitä uudelleen. '}
                {loydetyt.some((m) => m.luonnos) &&
                  'Kirjaa luonnos ensin, niin voit merkitä sen kuukauden maksuksi. '}
                Jos se on jokin muu maksu, voit kirjata uuden.
              </p>
              <div>
                <Button
                  variant="sec"
                  size="compact"
                  type="button"
                  disabled={kirjaa}
                  onClick={() => void laheta(true)}
                >
                  Kirjaa silti uusi maksu
                </Button>
              </div>
            </div>
          )}
          {virhe && (
            <p role="alert" className="text-[12.5px] text-[var(--danger)]">
              {virhe}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="sec" type="button" onClick={sulje}>
            Peruuta
          </Button>
          <Button type="button" disabled={kirjaa} onClick={() => void laheta()}>
            Kirjaa maksu
          </Button>
        </div>
      </div>
    </div>
  );
}
