import { useKpClient } from '@/app/KpClientProvider';
import { TaittuvaOtsikko } from '@/components/TaittuvaOtsikko';
import { Button } from '@/components/ui/button';
import { lataaTiedosto } from '@/lib/lataaTiedosto';
import type { IsoDate } from '@penni/engine';
import { type Cents, muotoileEuro } from '@penni/euro';
import { type ReactNode, useId, useState } from 'react';
import { IlmoituksenTila, ValmisMerkki } from './IlmoituksenTila.js';
import { OmaVeroMaksu } from './OmaVeroMaksu.js';
import {
  type KirjattuMaksu,
  type KohdistettuMaksu,
  type KuukausiYhteenveto,
  kuukaudenSava,
  kuukausiPaivasta,
  kuukausiTekstina,
} from './kuukausiyhteenveto.js';
import { haePalkkaAjot } from './palkkaAjoTiedot.js';
import { erillisilmoitus } from './palkkaAjonTiedostot.js';
import { tiedostoVirhe } from './tiedostoVirhe.js';

const OHJE = 'text-[12px] text-[var(--text-muted)]';

/** Tallentaa lähetysmerkinnän ja ilmoitetun summan (null = ei palkanmaksua). */
type Merkitse = (kuukausi: string, sava: Cents | null) => Promise<void>;

/** Poistaa kuukauden lähetysmerkinnän. */
type Peru = (kuukausi: string) => Promise<void>;

export interface KuukausiTiedot {
  yhteenveto: KuukausiYhteenveto;
  /** Kirjanpidon sairausvakuutusmaksu ei ole enää sama kuin lähetetyssä ilmoituksessa. */
  muuttunut: boolean;
  /** Kuukauden palkkatositteet, joilla ei ole palkkalaskentaa: niiden maksut puuttuvat luvuista. */
  ilmanLaskentaa: number;
  /** Jo kirjatut maksut, jotka voivat olla kuukauden kohdistamaton OmaVero-maksu. */
  kirjatutMaksut: readonly KirjattuMaksu[];
  /** Kuukauden OmaVero-maksuksi merkityt tositteet. */
  kohdistetutMaksut: readonly KohdistettuMaksu[];
}

const savaTekstina = (sava: Cents | null): string =>
  sava === null ? 'ei palkanmaksua' : `sairausvakuutusmaksu ${muotoileEuro(sava)}`;

/** Työnantajan erillisilmoitus: lataus, merkintä lähetetyksi ja ohje korjaamisesta. */
function Erillisilmoitus({
  tiedot: { yhteenveto, muuttunut, ilmanLaskentaa },
  tanaan,
  onMerkitse,
  onPeru,
}: {
  tiedot: KuukausiTiedot;
  tanaan: IsoDate;
  /** Puuttuu, kun merkintöjä ei voi tallentaa (asetus on vioittunut). */
  onMerkitse: Merkitse | undefined;
  onPeru: Peru | undefined;
}) {
  const client = useKpClient();
  const [tyossa, setTyossa] = useState(false);
  const [virhe, setVirhe] = useState<ReactNode>(null);
  /** Tässä näkymässä viimeksi ladatun tiedoston summa: merkintä tallentaa sen, joka on lähetetty. */
  const [ladattu, setLadattu] = useState<{ sava: Cents | null } | null>(null);
  const {
    kuukausi,
    ajot,
    erillisilmoitusLahetetty: lahetetty,
    erillisilmoitusSava: ilmoitettu,
  } = yhteenveto;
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
      const { nimi, xml, sava } = await erillisilmoitus(client, kuukausi);
      lataaTiedosto(xml, nimi, 'application/xml');
      setLadattu({ sava });
    });

  const merkitse = () =>
    tee(async () => {
      const sava = ladattu ? ladattu.sava : kuukaudenSava(await haePalkkaAjot(client), kuukausi);
      const summa = ladattu
        ? `Ilmoitettu summa: ${savaTekstina(sava)}.`
        : `Et ole ladannut tiedostoa tässä näkymässä, joten ilmoitetuksi summaksi tallennetaan kirjanpidon nykyinen: ${savaTekstina(sava)}. Tarkista, että se on sama kuin lähettämässäsi ilmoituksessa.`;
      if (
        !window.confirm(
          `Merkitäänkö erillisilmoitus ${teksti} lähetetyksi? Merkitse vasta, kun olet vienyt tiedoston Tulorekisteriin.\n\n${summa}`,
        )
      )
        return;
      await onMerkitse?.(kuukausi, sava);
    });

  const peru = () =>
    tee(async () => {
      if (
        !window.confirm(
          `Perutaanko erillisilmoituksen ${teksti} lähetysmerkintä? Ilmoitus ei poistu Tulorekisteristä: korjaa lähetetty ilmoitus ensin siellä.`,
        )
      )
        return;
      await onPeru?.(kuukausi);
      setLadattu(null);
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
      {eiPalkkoja && (lahetetty === undefined || ilmoitettu === null) && (
        <p className={OHJE}>
          Ei palkanmaksua: ilmoitus kertoo Tulorekisterille, että kuukaudelta ei maksettu palkkoja.
        </p>
      )}
      {lahetetty !== undefined ? (
        <p className={OHJE}>
          Kuukauden ilmoituksella on aina sama tunniste, joten Tulorekisteri hylkää uudelleen viedyn
          tiedoston kaksoiskappaleena. Korjaa lähetetty ilmoitus Tulorekisterin asiointipalvelussa.
          Peru merkintä, jos ilmoitusta ei ole lähetetty tai olet korjannut sen: uusi merkintä
          tallentaa kirjanpidon nykyisen summan.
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
          Kuukauden palkanmaksua on muutettu merkinnän jälkeen.{' '}
          {ilmoitettu === undefined
            ? 'Tarkista, että lähetetty summa pitää yhä paikkansa.'
            : `Ilmoituksessa: ${savaTekstina(ilmoitettu)}. Kirjanpidossa nyt: ${savaTekstina(eiPalkkoja ? null : yhteenveto.sava)}. Korjaa ilmoitus Tulorekisterin asiointipalvelussa.`}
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
        {lahetetty !== undefined && (
          <Button
            variant="sec"
            size="compact"
            type="button"
            disabled={tyossa || !onPeru}
            onClick={() => void peru()}
          >
            Peru lähetysmerkintä
          </Button>
        )}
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
  onPeru,
}: {
  tiedot: KuukausiTiedot;
  uusin: boolean;
  viite: string | undefined;
  tanaan: IsoDate;
  onMerkitse: Merkitse | undefined;
  onPeru: Peru | undefined;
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
        <Erillisilmoitus tiedot={tiedot} tanaan={tanaan} onMerkitse={onMerkitse} onPeru={onPeru} />
        {yhteenveto.ajot.length > 0 && (
          <OmaVeroMaksu
            yhteenveto={yhteenveto}
            kirjatut={tiedot.kirjatutMaksut}
            kohdistetut={tiedot.kohdistetutMaksut}
            viite={viite}
            tanaan={tanaan}
          />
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
  onPeru,
}: {
  kuukaudet: readonly KuukausiTiedot[];
  viite: string | undefined;
  tanaan: IsoDate;
  onMerkitse: Merkitse | undefined;
  onPeru: Peru | undefined;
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
          onPeru={onPeru}
        />
      ))}
    </div>
  );
}
