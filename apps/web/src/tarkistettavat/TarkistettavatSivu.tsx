import { useKumppanit } from '@/app/kysely';
import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/components/ui/button';
import { onkoTasmaysSilta } from '@/tasmays/silta';
import { useValittuTilikausi } from '@/tilikausi/valittuTilikausi';
import { Segmentit } from '@/tositteet/Aikavalitsin';
import { type TarkistusLehti, tallennaListanJarjestys } from '@/tositteet/listanJarjestys';
import { lueTositeSuodattimet, tallennaTositeSuodattimet } from '@/tositteet/suodattimet';
import type { Kumppani } from '@penni/engine';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useEffect, useState } from 'react';
import { KirjattavatLista } from './KirjattavatLista.js';
import { KuititLista } from './KuititLista.js';
import { tarkistettaviin } from './osoite.js';
import type { KirjausAjo } from './useKirjaaValitut.js';
import { useKirjattavienValinta } from './useKirjattavienValinta.js';
import { useKirjattavat, usePuuttuvatKuitit } from './useTarkistettavat.js';

const EI_KUMPPANEITA: Kumppani[] = [];

/**
 * Kuukauden työn viimeinen vaihe yhdellä listalla: luonnokset kirjataan kerralla ja puuttuvat
 * kuitit haetaan. Rajaus on valittu tilikausi.
 */
export function TarkistettavatSivu({ lehti }: { lehti: TarkistusLehti }) {
  const navigate = useNavigate();
  const { kausi } = useValittuTilikausi();
  const { data: kumppanit = EI_KUMPPANEITA } = useKumppanit();
  const kirjattavat = useKirjattavat(kausi);
  const kuitit = usePuuttuvatKuitit(kausi);
  const lista = useKirjattavienValinta(kirjattavat.rivit);
  const [kuittiviesti, setKuittiviesti] = useState('');

  const nyt = lehti === 'kuitit' ? kuitit : kirjattavat;
  // Avatun tositteen Edellinen/Seuraava kulkee tätä listaa ja paluu tulee tälle välilehdelle.
  useEffect(() => {
    if (nyt.valmis)
      tallennaListanJarjestys(
        lehti === 'kuitit' ? 'kaikki' : 'luonnos',
        nyt.rivit.map((t) => t.id),
        lehti,
      );
  }, [nyt.valmis, nyt.rivit, lehti]);

  const maara = (label: string, l: { valmis: boolean; rivit: readonly unknown[] }) =>
    l.valmis ? `${label} (${l.rivit.length})` : label;
  const { eteneminen } = lista;

  return (
    <>
      <TopBar
        otsikko="Tarkistettavat"
        toiminnot={
          lehti === 'kirjattavat' && lista.rivit.length > 0 ? (
            <Button
              type="button"
              disabled={lista.valittuja === 0 || eteneminen !== null}
              onClick={() => void lista.kirjaa()}
            >
              {eteneminen
                ? `Kirjataan ${eteneminen.valmiina + 1}/${eteneminen.kaikki}…`
                : `Kirjaa valitut (${lista.valittuja})`}
            </Button>
          ) : (
            // Napin korkuinen tyhjä: yläpalkki ei hypähdä välilehteä vaihdettaessa.
            <span aria-hidden className="h-[34px]" />
          )
        }
      />
      <section aria-label="tarkistettavat" className="flex-1 overflow-auto px-[22px] py-5">
        <div className="mb-4">
          <Segmentit
            otsikko="Näkymä"
            vaihtoehdot={[
              { arvo: 'kirjattavat', label: maara('Kirjattavat', kirjattavat) },
              { arvo: 'kuitit', label: maara('Kuitti puuttuu', kuitit) },
            ]}
            valittu={lehti}
            onValitse={(l: TarkistusLehti) =>
              void navigate({ ...tarkistettaviin(l), replace: true })
            }
          />
        </div>
        {/* Alue on aina paikallaan, jotta ruudunlukija kertoo siihen ilmestyvän tuloksen. */}
        <output className="block text-[12.5px] [&:not(:empty)]:mb-3">
          {lehti === 'kuitit' ? kuittiviesti : lista.tulos ? <Tulos ajo={lista.tulos} /> : null}
        </output>
        {nyt.virhe ? (
          <p role="alert" className="text-[12.5px] text-[var(--danger)]">
            Tositteiden lataaminen epäonnistui. Kokeile uudelleen.
          </p>
        ) : !nyt.valmis ? (
          <p className="text-[13px] text-[var(--text-muted)]">Ladataan…</p>
        ) : lehti === 'kuitit' ? (
          kuitit.rivit.length > 0 ? (
            <KuititLista
              rivit={kuitit.rivit}
              kumppanit={kumppanit}
              onViesti={setKuittiviesti}
              onEriSumma={lista.merkitseEriSumma}
            />
          ) : (
            <Tyhja>Kuitteja ei puutu.</Tyhja>
          )
        ) : kirjattavat.rivit.length > 0 ? (
          <KirjattavatLista lista={lista} kumppanit={kumppanit} />
        ) : (
          <Tyhja>Ei kirjattavia luonnoksia.</Tyhja>
        )}
      </section>
    </>
  );
}

function Tulos({ ajo: { kirjattu, virheet } }: { ajo: KirjausAjo }) {
  const kirjatut = kirjattu === 1 ? '1 tosite kirjattu.' : `${kirjattu} tositetta kirjattu.`;
  return (
    <>
      <span className={virheet.size > 0 ? 'text-[var(--danger)]' : 'text-[var(--positive)]'}>
        {virheet.size > 0
          ? `${kirjatut} ${virheet.size} ei onnistunut, syy näkyy rivillä.`
          : kirjatut}
      </span>{' '}
      {kirjattu > 0 ? (
        <Link
          to="/tositteet"
          // Lista muistaa viimeisen ryhmänsä, joka voi olla Luonnokset.
          onClick={() =>
            tallennaTositeSuodattimet({ ...lueTositeSuodattimet(), bucket: 'kirjanpidossa' })
          }
          className="font-medium text-[var(--accent)] hover:underline"
        >
          Näytä tositteet
        </Link>
      ) : null}
    </>
  );
}

/** Tyhjä lista: seuraava työ on uusi tiliote tai tosite. */
function Tyhja({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-[13.5px] text-[var(--text-muted)]">{children}</p>
      <Button variant="sec" asChild>
        {onkoTasmaysSilta() ? (
          <Link to="/tasmays">Tuo tiliote</Link>
        ) : (
          <Link to="/tositteet/uusi">Uusi tosite</Link>
        )}
      </Button>
    </div>
  );
}
