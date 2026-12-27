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
import { avoimetOmaVeroErat, kuukausiTekstina, maksuViennit } from './kuukausiyhteenveto.js';
import { PalkkaAjoVirhe } from './palkkaAjoTiedot.js';
import { usePalkatAsetukset } from './usePalkatAsetukset.js';

const KAIKKI_KIRJATUT = {};

function virheTeksti(e: unknown): string {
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
 * joten vanhentunut näkymä ei kirjaa maksua kahteen kertaan.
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
  onValmis: (tosite: StoredTosite) => void;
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

  const pankkitili = valittuTili ?? oma?.numero ?? vaihdot[0]?.numero;
  const omaVeroTili =
    palkkatiliLuonnos.EP ?? avoimetOmaVeroErat(tositteet ?? [], kuukausi)[0]?.tili;
  const omaVeroNimi = chart.find((t) => t.numero === omaVeroTili);
  const muut = (summa - avoinna) as Cents;

  async function laheta() {
    setVirhe(null);
    if (!onkoPvmValidi(pvm)) return setVirhe('Anna maksupäivä.');
    if (summaVirheellinen) return setVirhe('Tarkista maksettu summa.');
    if (pankkitili === undefined) return setVirhe('Valitse maksutili.');
    if (omaVeroTili === undefined) {
      return setVirhe('OmaVero-tiliä ei löydy. Tarkista palkkatilit palkka-asetuksista.');
    }
    setKirjaa(true);
    let tosite: StoredTosite;
    try {
      const erat = avoimetOmaVeroErat(await client.listaaTositteet({}), kuukausi);
      if (erat.reduce((s, e) => s + e.avoin, 0) !== avoinna) {
        throw new PalkkaAjoVirhe(
          'SYOTE',
          'Kuukauden avoin summa on muuttunut. Sulje ikkuna ja tarkista tilanne ennen kirjaamista.',
        );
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
    onValmis(tosite);
  }

  function sulje() {
    // Virheen jälkeen näkymä voi olla vanhentunut: haetaan tositteet uudelleen.
    if (virhe !== null) void qc.invalidateQueries({ queryKey: ['tositteet'] });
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
