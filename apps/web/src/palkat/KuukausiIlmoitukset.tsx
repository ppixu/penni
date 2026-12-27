import { useKpClient } from '@/app/KpClientProvider';
import { TaittuvaOtsikko } from '@/components/TaittuvaOtsikko';
import { Button } from '@/components/ui/button';
import { lataaTiedosto } from '@/lib/lataaTiedosto';
import type { IsoDate } from '@penni/engine';
import { type ReactNode, useId, useState } from 'react';
import { IlmoituksenTila, ValmisMerkki } from './IlmoituksenTila.js';
import { OmaVeroMaksu } from './OmaVeroMaksu.js';
import {
  type KuukausiYhteenveto,
  kuukausiPaivasta,
  kuukausiTekstina,
} from './kuukausiyhteenveto.js';
import { erillisilmoitus } from './palkkaAjonTiedostot.js';
import { tiedostoVirhe } from './tiedostoVirhe.js';

const OHJE = 'text-[12px] text-[var(--text-muted)]';

export interface KuukausiTiedot {
  yhteenveto: KuukausiYhteenveto;
  /** Palkanmaksua on tallennettu tai muokattu sen jälkeen, kun ilmoitus merkittiin lähetetyksi. */
  muuttunut: boolean;
  /** Kuukauden palkkatositteet, joilla ei ole palkkalaskentaa: niiden maksut puuttuvat luvuista. */
  ilmanLaskentaa: number;
}

/** Työnantajan erillisilmoitus: lataus, merkintä lähetetyksi ja ohje korjaamisesta. */
function Erillisilmoitus({
  tiedot: { yhteenveto, muuttunut, ilmanLaskentaa },
  tanaan,
  onMerkitse,
}: {
  tiedot: KuukausiTiedot;
  tanaan: IsoDate;
  /** Puuttuu, kun merkintöjä ei voi tallentaa (asetus on vioittunut). */
  onMerkitse: ((kuukausi: string) => Promise<void>) | undefined;
}) {
  const client = useKpClient();
  const [tyossa, setTyossa] = useState(false);
  const [virhe, setVirhe] = useState<ReactNode>(null);
  const { kuukausi, ajot, erillisilmoitusLahetetty: lahetetty } = yhteenveto;
  const teksti = kuukausiTekstina(kuukausi);
  const eiPalkkoja = ajot.length === 0;

  async function tee(toiminto: () => Promise<void>) {
    setTyossa(true);
    setVirhe(null);
    try {
      await toiminto();
    } catch (e) {
      setVirhe(tiedostoVirhe(e));
    } finally {
      setTyossa(false);
    }
  }

  const lataa = () =>
    tee(async () => {
      const { nimi, xml } = await erillisilmoitus(client, kuukausi);
      lataaTiedosto(xml, nimi, 'application/xml');
    });

  const merkitse = () =>
    tee(async () => {
      if (
        !window.confirm(
          `Merkitäänkö erillisilmoitus ${teksti} lähetetyksi? Merkitse vasta, kun olet vienyt tiedoston Tulorekisteriin.`,
        )
      )
        return;
      await onMerkitse?.(kuukausi);
    });

  return (
    <section aria-label={`Erillisilmoitus ${teksti}`} className="flex max-w-2xl flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-[13px] font-semibold">Työnantajan erillisilmoitus</h3>
        <IlmoituksenTila
          lahetetty={lahetetty}
          maarapaiva={yhteenveto.erillisilmoitusMaarapaiva}
          tanaan={tanaan}
        />
      </div>
      {eiPalkkoja && (
        <p className={OHJE}>
          Ei palkanmaksua: ilmoitus kertoo Tulorekisterille, että kuukaudelta ei maksettu palkkoja.
        </p>
      )}
      {lahetetty !== undefined ? (
        <p className={OHJE}>
          Kuukauden ilmoituksella on aina sama tunniste, joten Tulorekisteri hylkää uudelleen viedyn
          tiedoston kaksoiskappaleena. Korjaa lähetetty ilmoitus Tulorekisterin asiointipalvelussa.
        </p>
      ) : (
        <p className={OHJE}>
          {kuukausi >= kuukausiPaivasta(tanaan)
            ? 'Kuukausi on kesken. Vie ilmoitus vasta, kun kaikki kuukauden palkat on tallennettu: kuukaudesta voi viedä vain yhden tiedoston.'
            : 'Lataa tiedosto, vie se Tulorekisterin lataus- ja tallennuspalveluun ja merkitse ilmoitus lähetetyksi.'}
        </p>
      )}
      {muuttunut && (
        <p className="text-[12px] text-[var(--warning)]">
          Kuukauden palkanmaksua on muutettu merkinnän jälkeen. Tarkista, että lähetetty summa pitää
          yhä paikkansa.
        </p>
      )}
      {ilmanLaskentaa > 0 && (
        <p className="text-[12px] text-[var(--warning)]">
          Kuukaudella on myös {ilmanLaskentaa}{' '}
          {ilmanLaskentaa === 1 ? 'palkkatosite' : 'palkkatositetta'} ilman palkkalaskentaa. Niiden
          maksut eivät ole mukana ilmoituksessa eivätkä OmaVero-summissa.
        </p>
      )}
      {virhe && (
        <p role="alert" className="text-[12.5px] text-[var(--danger)]">
          {virhe}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="sec"
          size="compact"
          type="button"
          disabled={tyossa}
          onClick={() => void lataa()}
        >
          Lataa XML
        </Button>
        {lahetetty === undefined && (
          <Button
            variant="sec"
            size="compact"
            type="button"
            disabled={tyossa || !onMerkitse}
            onClick={() => void merkitse()}
          >
            Merkitse lähetetyksi
          </Button>
        )}
      </div>
    </section>
  );
}

function Kuukausi({
  tiedot,
  uusin,
  viite,
  tanaan,
  onMerkitse,
}: {
  tiedot: KuukausiTiedot;
  uusin: boolean;
  viite: string | undefined;
  tanaan: IsoDate;
  onMerkitse: ((kuukausi: string) => Promise<void>) | undefined;
}) {
  const { yhteenveto } = tiedot;
  const sisaltoId = useId();
  const lahetetty = yhteenveto.erillisilmoitusLahetetty !== undefined;
  const maksettu = yhteenveto.avoinEra === 0;
  // Oletustila lasketaan vain kerran: kuukausi ei taitu kiinni kesken työn, kun se valmistuu.
  const [auki, setAuki] = useState(uusin || !lahetetty || !maksettu);
  return (
    <div className="flex flex-col gap-4 border-t border-[var(--border)] pt-3">
      <h2 className="flex flex-wrap items-center gap-3 text-[15px] font-[650]">
        <TaittuvaOtsikko auki={auki} hallitsee={sisaltoId} onVaihda={() => setAuki((a) => !a)}>
          {kuukausiTekstina(yhteenveto.kuukausi)}
        </TaittuvaOtsikko>
        {!auki && lahetetty && maksettu && <ValmisMerkki>Valmis</ValmisMerkki>}
      </h2>
      <div id={sisaltoId} className={auki ? 'flex flex-col gap-6 pb-2' : 'hidden'}>
        <Erillisilmoitus tiedot={tiedot} tanaan={tanaan} onMerkitse={onMerkitse} />
        {yhteenveto.ajot.length > 0 && (
          <OmaVeroMaksu yhteenveto={yhteenveto} viite={viite} tanaan={tanaan} />
        )}
      </div>
    </div>
  );
}

/** Maksukuukaudet uusin ensin: erillisilmoitus ja OmaVero-maksu. Valmiit vanhat ovat taitettuina. */
export function KuukausiIlmoitukset({
  kuukaudet,
  viite,
  tanaan,
  onMerkitse,
}: {
  kuukaudet: readonly KuukausiTiedot[];
  viite: string | undefined;
  tanaan: IsoDate;
  onMerkitse: ((kuukausi: string) => Promise<void>) | undefined;
}) {
  if (kuukaudet.length === 0) return null;
  return (
    <div className="flex flex-col gap-4">
      {kuukaudet.map((k, i) => (
        <Kuukausi
          key={k.yhteenveto.kuukausi}
          tiedot={k}
          uusin={i === 0}
          viite={viite}
          tanaan={tanaan}
          onMerkitse={onMerkitse}
        />
      ))}
    </div>
  );
}
