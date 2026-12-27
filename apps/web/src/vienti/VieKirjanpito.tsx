import { useKpClient } from '@/app/KpClientProvider';
import { useInit } from '@/app/kysely';
import { Button } from '@/components/ui/button';
import { lataaSelaimeen } from '@/laskutus/lataaLaskuPdf';
import { useState } from 'react';
import { HENKILOTIETOASETUKSET, rakennaVienti } from './rakennaVienti';

/** Asetukset-sivun "Vie kirjanpito" -osion sisältö: selitys ja lataus zip-pakettina. */
export function VieKirjanpito() {
  const client = useKpClient();
  const asetukset = useInit().data?.asetukset;
  const onTyontekijoita = HENKILOTIETOASETUKSET.some((k) => asetukset?.[k] !== undefined);
  const [tyontekijatiedot, setTyontekijatiedot] = useState(false);
  const [kesken, setKesken] = useState(false);
  const [virhe, setVirhe] = useState<string | null>(null);

  async function vie() {
    setKesken(true);
    setVirhe(null);
    try {
      const { tiedostonimi, zip } = await rakennaVienti({ client, tyontekijatiedot });
      lataaSelaimeen(zip, tiedostonimi, 'application/zip');
    } catch (e) {
      setVirhe(e instanceof Error ? e.message : 'Viennin luonti epäonnistui.');
    } finally {
      setKesken(false);
    }
  }

  return (
    <>
      <p className="text-[12.5px] text-[var(--text-muted)]">
        Lataa koko kirjanpito yhtenä zip-pakettina: avoimet CSV-tiedostot, täydellinen JSON, kaikki
        liitteet ja tarkistesummat. Paketin voi viedä toiseen ohjelmaan tai säilyttää sellaisenaan.
      </p>
      {onTyontekijoita && (
        <>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={tyontekijatiedot}
              disabled={kesken}
              onChange={(e) => setTyontekijatiedot(e.target.checked)}
            />
            Ota mukaan työntekijöiden henkilötiedot
          </label>
          {tyontekijatiedot ? (
            <p role="alert" className="text-[12.5px] text-[var(--danger)]">
              Pakettiin tulevat työntekijöiden henkilötunnukset, osoitteet, tilinumerot ja palkat
              salaamattomina. Säilytä se turvallisessa paikassa äläkä lähetä sitä sähköpostilla.
            </p>
          ) : (
            <p className="text-[12.5px] text-[var(--text-muted)]">
              Työntekijärekisteri jää pois paketista. Palkkatositteet ja niiden liitteenä olevat
              palkkalaskelmat ovat aina mukana.
            </p>
          )}
        </>
      )}
      {virhe && <p className="text-[12.5px] text-[var(--danger)]">{virhe}</p>}
      <div>
        <Button variant="sec" type="button" disabled={kesken} onClick={vie}>
          {kesken ? 'Viedään…' : 'Vie kirjanpito'}
        </Button>
      </div>
    </>
  );
}
