import { useKpClient } from '@/app/KpClientProvider';
import { useInit } from '@/app/kysely';
import { Button } from '@/components/ui/button';
import { lataaTiedosto } from '@/lib/lataaTiedosto';
import { useState } from 'react';
import { onTyontekijoita, rakennaVienti } from './rakennaVienti';

/** Asetukset-sivun "Vie kirjanpito" -osion sisältö: selitys ja lataus zip-pakettina. */
export function VieKirjanpito() {
  const client = useKpClient();
  const { data: init } = useInit();
  const tyontekijoita = init !== undefined && onTyontekijoita(init.asetukset);
  const [tyontekijatMukaan, setTyontekijatMukaan] = useState(false);
  const [kesken, setKesken] = useState(false);
  const [virhe, setVirhe] = useState<string | null>(null);

  async function vie() {
    setKesken(true);
    setVirhe(null);
    try {
      const { tiedostonimi, zip } = await rakennaVienti({ client, tyontekijatMukaan });
      lataaTiedosto(zip, tiedostonimi, 'application/zip');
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
      {tyontekijoita && (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={tyontekijatMukaan}
              onChange={(e) => setTyontekijatMukaan(e.target.checked)}
            />
            Sisällytä työntekijöiden henkilötunnukset ja tilinumerot
          </label>
          <p className="text-[12px] text-[var(--text-muted)]">
            {tyontekijatMukaan
              ? 'Paketti ei ole salattu. Anna se vain niille, joilla on oikeus käsitellä näitä tietoja.'
              : 'Työntekijärekisteri jää pois paketista. Tositteisiin liitetyissä palkkalaskelmissa on silti työntekijän osoite ja tilinumero.'}
          </p>
        </div>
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
