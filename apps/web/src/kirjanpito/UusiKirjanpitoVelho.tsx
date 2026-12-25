import { useAsetaKirjanpito, useKpClient } from '@/app/KpClientProvider';
import { useInit } from '@/app/kysely';
import { kelvollinenKausi } from '@/client/luoSiemen';
import { luoOpfsKirjanpito } from '@/client/makeClient';
import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/components/ui/button';
import { annaKirjatSilta } from '@/kirjat/silta';
import { kuluvaVuosi } from '@/lib/tanaan';
import { siivoaIpcVirhe } from '@/tasmays/ipcVirhe';
import { onkoTyopoyta } from '@/tuonti/silta';
import { oletusAsetukset } from '@penni/charts';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { onkoTositteita } from './onkoTositteita.js';

const MUODOT = Object.entries(oletusAsetukset.muodot as Record<string, { fi?: string }>).map(
  ([koodi, nimet]) => ({ koodi, nimi: nimet.fi ?? koodi }),
);

const LK_LUOKKA =
  'rounded-[var(--radius-input)] border border-[var(--border-strong)] px-[10px] py-2 text-[13px]';
const LABEL_LUOKKA =
  'flex flex-col gap-1 text-[9.5px] font-semibold uppercase tracking-[0.6px] text-[var(--text-subtle)]';

export function UusiKirjanpitoVelho() {
  const navigate = useNavigate();
  const client = useKpClient();
  const { data: init } = useInit();
  const asetaKirjanpito = useAsetaKirjanpito();
  const [vaihe, setVaihe] = useState(1);
  const [nimi, setNimi] = useState('');
  const [muoto, setMuoto] = useState('');
  const [alv, setAlv] = useState(false);
  const tanaVuosi = kuluvaVuosi();
  const [alkaa, setAlkaa] = useState(`${tanaVuosi}-01-01`);
  const [loppuu, setLoppuu] = useState(`${tanaVuosi}-12-31`);

  const kausiOk = kelvollinenKausi(alkaa, loppuu);

  const [luodaan, setLuodaan] = useState(false);
  const [vahvista, setVahvista] = useState(false);
  const [virhe, setVirhe] = useState<string | null>(null);

  async function valmis(korvaaminenVahvistettu: boolean) {
    setLuodaan(true);
    setVahvista(false);
    setVirhe(null);
    const syote = {
      nimi: nimi.trim(),
      muoto,
      alvVelvollinen: alv,
      kausiAlkaa: alkaa,
      kausiLoppuu: loppuu,
    };
    try {
      if (onkoTyopoyta()) {
        // Pääprosessi kysyy tallennuspaikan ja lataa ikkunaan uuden kirjan. Jos lupaus ratkeaa
        // tämän sivun ollessa yhä auki, käyttäjä perui dialogin: velho jää ennalleen.
        await annaKirjatSilta().luoKirja(syote);
        return;
      }
      // Selaimessa on yksi kirja, jonka uusi korvaa. Tarkistetaan suoraan kirjasta juuri ennen
      // luontia, ei kyselyvälimuistista.
      if (!korvaaminenVahvistettu && (await onkoTositteita(client))) {
        setVahvista(true);
        return;
      }
      // Pudota+rakenna+siemennä ainoa OPFS-kanta → uusi kirjanpito säilyy myös sivun uudelleenlatauksessa.
      asetaKirjanpito(await luoOpfsKirjanpito(syote));
      void navigate({ to: '/' });
    } catch (e) {
      setVirhe(siivoaIpcVirhe(e instanceof Error ? e.message : String(e)));
    } finally {
      setLuodaan(false);
    }
  }

  return (
    <>
      <TopBar otsikko="Uusi kirjanpito" alaotsikko={`Vaihe ${vaihe} / 3`} />
      <section
        aria-label="uusi-kirjanpito"
        className="flex flex-1 flex-col gap-5 overflow-auto px-[22px] py-5"
      >
        {vaihe === 1 && (
          <div className="flex max-w-md flex-col gap-4">
            <label className={LABEL_LUOKKA}>
              Organisaation nimi
              <input
                type="text"
                aria-label="Organisaation nimi"
                value={nimi}
                onChange={(e) => setNimi(e.target.value)}
                className={LK_LUOKKA}
              />
            </label>
            <label className={LABEL_LUOKKA}>
              Yritysmuoto
              <select
                aria-label="Yritysmuoto"
                value={muoto}
                onChange={(e) => setMuoto(e.target.value)}
                className={LK_LUOKKA}
              >
                <option value="" disabled>
                  Valitse yritysmuoto
                </option>
                {MUODOT.map((m) => (
                  <option key={m.koodi} value={m.koodi}>
                    {m.nimi}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={alv} onChange={(e) => setAlv(e.target.checked)} />
              Arvonlisäverovelvollinen
            </label>
            <div>
              <Button
                type="button"
                disabled={nimi.trim() === '' || muoto === ''}
                onClick={() => setVaihe(2)}
              >
                Seuraava
              </Button>
            </div>
          </div>
        )}

        {vaihe === 2 && (
          <div className="flex max-w-md flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className={LABEL_LUOKKA}>Tilikartta</legend>
              <label className="flex items-center gap-2 text-[13px]">
                <input type="radio" name="kartta" value="yritys" defaultChecked />
                Yritys (oy, tmi, ay, ky, osk)
              </label>
              {muoto === 'tmi' && (
                <p className="ml-6 text-[12px] text-[var(--text-muted)]">
                  Toiminimelle näytetään aluksi vain pienyrittäjän perustilit. Muut tilit saa
                  näkyviin tilikartasta.
                </p>
              )}
              <label className="flex items-center gap-2 text-[13px] text-[var(--text-subtle)]">
                <input type="radio" name="kartta" value="yhdistys" disabled />
                Yhdistys — tulossa
              </label>
              <label className="flex items-center gap-2 text-[13px] text-[var(--text-subtle)]">
                <input type="radio" name="kartta" value="asoy" disabled />
                Asunto-osakeyhtiö — tulossa
              </label>
            </fieldset>
            <div className="flex gap-2">
              <Button variant="sec" type="button" onClick={() => setVaihe(1)}>
                Takaisin
              </Button>
              <Button type="button" onClick={() => setVaihe(3)}>
                Seuraava
              </Button>
            </div>
          </div>
        )}

        {vaihe === 3 && (
          <div className="flex max-w-md flex-col gap-4">
            <label className={LABEL_LUOKKA}>
              Tilikausi alkaa
              <input
                type="date"
                aria-label="Tilikausi alkaa"
                value={alkaa}
                onChange={(e) => setAlkaa(e.target.value)}
                className={`${LK_LUOKKA} tabular-nums`}
              />
            </label>
            <label className={LABEL_LUOKKA}>
              Tilikausi päättyy
              <input
                type="date"
                aria-label="Tilikausi päättyy"
                value={loppuu}
                onChange={(e) => setLoppuu(e.target.value)}
                className={`${LK_LUOKKA} tabular-nums`}
              />
            </label>
            {!kausiOk && (
              <p role="alert" className="text-[12.5px] text-[var(--danger)]">
                Tilikauden tulee päättyä alkamisen jälkeen ja kestää enintään 18 kuukautta.
              </p>
            )}
            {virhe && (
              <p role="alert" className="text-[12.5px] text-[var(--danger)]">
                {virhe}
              </p>
            )}
            {vahvista ? (
              <div
                role="alertdialog"
                aria-labelledby="korvaa-otsikko"
                aria-describedby="korvaa-teksti"
                className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-[12.5px]"
              >
                <h2 id="korvaa-otsikko" className="font-semibold text-[var(--danger)]">
                  Nykyinen kirjanpito poistetaan
                </h2>
                <p id="korvaa-teksti">
                  Selaimessa on yksi kirjanpito kerrallaan. Uusi kirjanpito korvaa nykyisen
                  kirjanpidon{init?.asetukset.Nimi ? ` ”${init.asetukset.Nimi}”` : ''} ja kaikki sen
                  tositteet. Poistettua ei voi palauttaa.
                </p>
                <div className="flex gap-2">
                  <Button variant="sec" type="button" autoFocus onClick={() => setVahvista(false)}>
                    Peruuta
                  </Button>
                  <Button type="button" disabled={!kausiOk} onClick={() => void valmis(true)}>
                    Korvaa nykyinen kirjanpito
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button variant="sec" type="button" disabled={luodaan} onClick={() => setVaihe(2)}>
                  Takaisin
                </Button>
                <Button
                  type="button"
                  disabled={!kausiOk || luodaan}
                  onClick={() => void valmis(false)}
                >
                  Luo kirjanpito
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
