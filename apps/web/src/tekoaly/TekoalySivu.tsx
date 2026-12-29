import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/editori/SegmentedControl';
import { useKopiointi } from '@/lib/useKopiointi';
import { siivoaIpcVirhe } from '@/tasmays/ipcVirhe';
import type { ClaudeTulos } from '@penni/tuonti';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import {
  ESIMERKKI,
  ESIMERKKIKANSIO,
  type Yhteys,
  claudeCodeKomento,
  codexKomento,
  jsonAsetus,
  tiedostonNimi,
} from './yhteys';

const TEKSTI = 'text-[13px] leading-[1.55] text-[var(--text)]';
const PIENI = 'text-[12px] leading-[1.5] text-[var(--text-muted)]';
const HUOMAUTUS =
  'max-w-2xl rounded-[var(--radius-card)] bg-[var(--accent-soft)] px-[14px] py-[10px]';

function Osio({ otsikko, children }: { otsikko: string; children: ReactNode }) {
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <h2 className="text-[15px] font-[650]">{otsikko}</h2>
      {children}
    </div>
  );
}

function Koodi({ children }: { children: string }) {
  return (
    <code className="select-text rounded-[4px] bg-[var(--track)] px-[5px] py-[1px] text-[11.5px] [overflow-wrap:anywhere]">
      {children}
    </code>
  );
}

function Kopioitava({
  nimi,
  teksti,
  koodi = false,
}: { nimi: string; teksti: string; koodi?: boolean }) {
  const { kopioitu, viesti, kopioi } = useKopiointi<true>();
  const epaonnistui = viesti !== '' && !viesti.startsWith('Kopioitu');
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-subtle)] p-3 puhelin:flex-col">
        {koodi ? (
          <pre className="min-w-0 flex-1 select-text whitespace-pre-wrap text-[12px] leading-[1.55] [overflow-wrap:anywhere]">
            <code>{teksti}</code>
          </pre>
        ) : (
          <p className={`${TEKSTI} min-w-0 flex-1 select-text`}>{teksti}</p>
        )}
        <Button
          variant={koodi ? 'pri' : 'sec'}
          size="compact"
          type="button"
          aria-label={`Kopioi ${nimi}`}
          className="shrink-0"
          onClick={() => void kopioi(true, nimi, teksti)}
        >
          {kopioitu ? '✓ Kopioitu' : 'Kopioi'}
        </Button>
      </div>
      <p aria-live="polite" className={epaonnistui ? PIENI : 'sr-only'}>
        {epaonnistui ? 'Kopiointi ei onnistunut. Valitse teksti ja kopioi se käsin.' : ''}
        {kopioitu ? `Kopioitu: ${nimi}` : ''}
      </p>
    </div>
  );
}

function Vaiheet({ children }: { children: ReactNode }) {
  return <ol className={`${TEKSTI} flex list-decimal flex-col gap-1 pl-5`}>{children}</ol>;
}

/** Päätteessä ajettava lisäyskomento (Claude Code ja Codex). */
function Paatteessa({
  ohjelma,
  komento,
  poisto,
}: { ohjelma: string; komento: string; poisto: string }) {
  return (
    <>
      <Vaiheet>
        <li>Avaa Macin Pääte.</li>
        <li>Liitä komento ja paina Enter.</li>
        <li>Avaa {ohjelma} uudelleen ja kysy jotain kirjanpidostasi.</li>
      </Vaiheet>
      <Kopioitava nimi="komento" teksti={komento} koodi />
      <p className={PIENI}>
        Vaihdoitko kirjaa tai asetuksia? Poista ensin vanha yhteys: <Koodi>{poisto}</Koodi>
      </p>
    </>
  );
}

function ClaudeKasin({ yhteys }: { yhteys: Yhteys }) {
  return (
    <>
      <Vaiheet>
        <li>Avaa Clauden asetukset ja valitse Developer → Edit Config.</li>
        <li>
          Avaa tiedosto <Koodi>claude_desktop_config.json</Koodi> TextEditissä. Jos se on tyhjä,
          liitä tämä sen sisällöksi. Jos siinä on jo asetuksia, älä korvaa niitä: lisää vain
          penni-kohta <Koodi>mcpServers</Koodi>-osaan. Tallenna.
        </li>
        <li>Lopeta Claude (⌘Q) ja avaa se uudelleen.</li>
      </Vaiheet>
      <Kopioitava nimi="asetus" teksti={jsonAsetus(yhteys)} koodi />
    </>
  );
}

const CLAUDE_VIESTIT: Record<ClaudeTulos, string> = {
  lisatty: 'Lisätty. Lopeta Claude (⌘Q) ja avaa se uudelleen.',
  peruttu: '',
  eiClaudea:
    'Claude Desktopia ei löytynyt. Asenna se ja avaa se kerran, ja yritä sitten uudelleen.',
  lukukelvoton:
    'Clauden asetustiedostoa ei voitu lukea, joten Penni ei muuttanut sitä. Lisää Penni käsin alla olevan ohjeen mukaan.',
};

/** Claude Desktopin yhdistäminen napista; ohje käsin lisäämiseen jää varalle. */
function ClaudeDesktop({ yhteys }: { yhteys: Yhteys }) {
  const silta = window.penni;
  const tyopoyta = silta?.tekoalyTiedot !== undefined;
  const [kesken, setKesken] = useState(false);
  const [vastaus, setVastaus] = useState<{
    asetus: string;
    tulos: ClaudeTulos | 'virhe';
    viesti: string;
  } | null>(null);

  // Vanhassa työpöytäversiossa ei ole lisäystä.
  if (tyopoyta && !silta?.yhdistaClaude) return <ClaudeKasin yhteys={yhteys} />;

  // Vastaus koskee vain asetusta, jolla se saatiin: muutettu valinta vaatii uuden lisäyksen.
  const asetus = jsonAsetus(yhteys);
  const nyt = vastaus?.asetus === asetus ? vastaus : null;
  const { kansio, vainLuku, palkat } = yhteys;

  const lisaa = async () => {
    setKesken(true);
    setVastaus(null);
    try {
      const tulos = await silta?.yhdistaClaude?.({ kansio, vainLuku, palkat });
      if (tulos) setVastaus({ asetus, tulos, viesti: CLAUDE_VIESTIT[tulos] });
    } catch (e) {
      const syy = siivoaIpcVirhe(e instanceof Error ? e.message : String(e));
      setVastaus({ asetus, tulos: 'virhe', viesti: `Lisääminen ei onnistunut. ${syy}` });
    } finally {
      setKesken(false);
    }
  };

  return (
    <>
      <div className="flex flex-col items-start gap-2">
        {nyt?.tulos !== 'lisatty' && (
          <Button
            type="button"
            disabled={!tyopoyta || kesken}
            aria-describedby={tyopoyta ? undefined : 'claude-vain-mac'}
            onClick={() => void lisaa()}
          >
            Lisää Claude Desktopiin
          </Button>
        )}
        {!tyopoyta && (
          <p id="claude-vain-mac" className={PIENI}>
            Nappi toimii Pennin Mac-sovelluksessa.
          </p>
        )}
        <p
          aria-live="polite"
          className={nyt?.tulos === 'lisatty' ? `${TEKSTI} font-medium` : TEKSTI}
        >
          {nyt?.viesti}
        </p>
      </div>
      <details open={nyt?.tulos === 'lukukelvoton' || nyt?.tulos === 'virhe'}>
        <summary className={`${PIENI} cursor-pointer hover:text-[var(--text)]`}>
          Lisää käsin
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <ClaudeKasin yhteys={yhteys} />
        </div>
      </details>
    </>
  );
}

const TEKOALYT: { label: string; Ohje: (p: { yhteys: Yhteys }) => ReactNode }[] = [
  {
    label: 'Claude Desktop',
    Ohje: ClaudeDesktop,
  },
  {
    label: 'Claude Code',
    Ohje: ({ yhteys }) => (
      <Paatteessa
        ohjelma="Claude Code"
        komento={claudeCodeKomento(yhteys)}
        poisto="claude mcp remove --scope user penni"
      />
    ),
  },
  {
    label: 'Codex',
    Ohje: ({ yhteys }) => (
      <Paatteessa ohjelma="Codex" komento={codexKomento(yhteys)} poisto="codex mcp remove penni" />
    ),
  },
  {
    label: 'Muu (MCP)',
    Ohje: ({ yhteys }) => (
      <>
        <p className={TEKSTI}>
          Lisää ohjelmaan paikallinen MCP-palvelin (stdio). Useimmat ohjelmat lukevat asetuksen
          tässä muodossa:
        </p>
        <Kopioitava nimi="asetus" teksti={jsonAsetus(yhteys)} koodi />
      </>
    ),
  },
];

function Valinta({
  nimi,
  selite,
  arvo,
  onMuutos,
}: { nimi: string; selite: ReactNode; arvo: boolean; onMuutos: (arvo: boolean) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <label className={`${TEKSTI} flex items-center gap-2 font-medium`}>
        <input type="checkbox" checked={arvo} onChange={(e) => onMuutos(e.target.checked)} />
        {nimi}
      </label>
      <p className={`${PIENI} pl-[21px]`}>{selite}</p>
    </div>
  );
}

const ESTEET = {
  appstore:
    'App Storen Penni ei voi antaa yhteyttä muille ohjelmille. Lataa sitä varten Mac-versio osoitteesta penni.pro.',
  sijainti:
    'Siirrä Penni ensin Ohjelmat-kansioon ja avaa se sieltä. Nykyisestä paikasta yhteys katkeaisi.',
};

/** Pyynnöt; `kirjoittaa` = vaatii oikeuden tehdä luonnoksia ja liittää kuitteja. */
const PYYNNOT = [
  {
    nimi: 'kuukauden kirjaus',
    kirjoittaa: true,
    teksti:
      'Valmistele viime kuukausi Penniin. Lue tiliote kuittikansiosta, tee luonnokset ja liitä täsmäävät kuitit. Kysy, jos jokin on epäselvää.',
  },
  {
    nimi: 'kuittien haku',
    kirjoittaa: true,
    teksti:
      'Katso Pennistä, mistä ostoista puuttuu kuitti. Etsi ne sähköpostistani, tallenna kuittikansioon ja liitä oikeisiin tositteisiin. Kerro lopuksi, mitä ei löytynyt.',
    lisa: 'Tekoälylläsi pitää olla oma yhteys sähköpostiisi. Penni ei lue sähköpostia.',
  },
  {
    nimi: 'vuoden tilanne',
    kirjoittaa: false,
    teksti:
      'Miten yrityksen vuosi on mennyt tähän mennessä? Vertaa myyntiä ja kuluja viime vuoteen ja kerro suurimmat muutokset.',
  },
];

/** Oman tekoälyn yhdistäminen: valmis komento avoimelle kirjalle, asetukset ja rajat. */
export function TekoalySivu() {
  const silta = window.penni;
  const tyopoyta = silta?.tekoalyTiedot !== undefined;
  const { data: tiedot, error } = useQuery({
    queryKey: ['tekoaly', 'tiedot'],
    queryFn: () => silta?.tekoalyTiedot?.() ?? ESIMERKKI,
    staleTime: 0,
  });
  const [valittu, setValittu] = useState(0);
  const [valittuKansio, setKansio] = useState<string | null>(null);
  const [vainLuku, setVainLuku] = useState(false);
  const [palkat, setPalkat] = useState(false);

  const kansio = tyopoyta ? valittuKansio : ESIMERKKIKANSIO;
  const Ohje = (TEKOALYT[valittu] ?? TEKOALYT[0])?.Ohje;

  return (
    <>
      <TopBar otsikko="Tekoäly" alaotsikko="Vapaaehtoinen" />
      <section
        aria-label="tekoäly"
        className="flex flex-1 flex-col gap-8 overflow-auto px-[22px] py-5"
      >
        <p className={`${TEKSTI} max-w-2xl`}>
          Oma tekoälysi tekee luonnokset, sinä tarkistat ja kirjaat ne{' '}
          <Link to="/tarkistettavat" className="text-[var(--accent)] hover:underline">
            Tarkistettavat-sivulla
          </Link>
          . Penni toimii myös ilman tekoälyä.
        </p>

        <p className={`${TEKSTI} max-w-2xl`}>
          Tarvitset Macille asennetun tekoälyohjelman, kuten Clauden tai Codexin. Selaimessa
          käytetty tekoäly ei pääse koneellasi olevaan kirjanpitoon.
        </p>

        {!tyopoyta && (
          <p className={`${HUOMAUTUS} ${TEKSTI}`}>
            Yhteys toimii Pennin Mac-sovelluksessa. Tässä polut ovat esimerkkejä.
          </p>
        )}
        {error && (
          <p role="alert" className={`${TEKSTI} text-[var(--danger)]`}>
            Kirjan tietoja ei saatu: {error.message}
          </p>
        )}

        {tiedot?.este && <p className={`${HUOMAUTUS} ${TEKSTI}`}>{ESTEET[tiedot.este]}</p>}

        {tiedot && !tiedot.este && (
          <>
            <Osio otsikko="1. Mitä tekoäly saa tehdä">
              {!vainLuku && (
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className={`${TEKSTI} font-medium`}>Kuittikansio</span>
                    {kansio && <Koodi>{kansio}</Koodi>}
                    {tyopoyta && (
                      <Button
                        variant="sec"
                        size="compact"
                        type="button"
                        onClick={async () => {
                          const uusi = await silta?.valitseTekoalynKansio?.();
                          if (uusi) setKansio(uusi);
                        }}
                      >
                        {kansio ? 'Vaihda' : 'Valitse kansio'}
                      </Button>
                    )}
                  </div>
                  <p className={PIENI}>
                    Penni antaa tekoälyn lukea tiliotteita ja kuitteja vain tästä kansiosta. Ilman
                    kansiota kuitteja ei voi liittää.
                  </p>
                </div>
              )}
              <Valinta
                nimi="Vain luku"
                selite="Tekoäly voi kysyä kirjanpidosta, mutta ei tee luonnoksia eikä liitä kuitteja."
                arvo={vainLuku}
                onMuutos={setVainLuku}
              />
              <Valinta
                nimi="Näytä palkat ja yksityishenkilöt"
                selite={
                  palkat
                    ? 'Tekoäly näkee myös yksittäiset palkat sekä työntekijöiden ja yksityisasiakkaiden nimet.'
                    : 'Nyt yksittäiset palkat sekä työntekijöiden ja yksityisasiakkaiden nimet piilotetaan. Penni tunnistaa ne nimistä ja tileistä, joten jotain voi jäädä näkyviin. Palkkojen yhteissummat näkyvät aina: jos työntekijöitä on yksi, summa on hänen palkkansa.'
                }
                arvo={palkat}
                onMuutos={setPalkat}
              />
            </Osio>

            <Osio otsikko="2. Yhdistä">
              <p className={TEKSTI}>
                Tekoälyn lukemat tiedot lähtevät sen palveluntarjoajalle, esimerkiksi Anthropicille
                tai OpenAI:lle.
              </p>
              <div>
                <SegmentedControl
                  nimi="Tekoäly"
                  vaihtoehdot={TEKOALYT.map(({ label }, arvo) => ({ arvo, label }))}
                  arvo={valittu}
                  onMuutos={setValittu}
                />
              </div>
              {Ohje && (
                <Ohje
                  yhteys={{
                    komento: tiedot.komento,
                    kirja: tiedot.kirja,
                    kansio,
                    vainLuku,
                    palkat,
                  }}
                />
              )}
              <p className={PIENI}>
                Yhteys koskee avointa kirjaa {tiedostonNimi(tiedot.kirja)}. Pennin ei tarvitse olla
                auki, kun tekoäly käyttää sitä.
              </p>
            </Osio>
          </>
        )}

        <Osio otsikko="Kokeile näitä">
          {PYYNNOT.filter((p) => !vainLuku || !p.kirjoittaa).map((p) => (
            <div key={p.nimi} className="flex flex-col gap-1">
              <Kopioitava nimi={p.nimi} teksti={p.teksti} />
              {p.lisa && <p className={PIENI}>{p.lisa}</p>}
            </div>
          ))}
        </Osio>

        <Osio otsikko="Tiedot ja rajat">
          <p className={TEKSTI}>Penni ei itse lähetä tietojasi minnekään.</p>
          <p className={TEKSTI}>
            Pennin kautta tekoäly ei voi kirjata tositteita, muuttaa tai poistaa kirjattuja, lukita
            kausia eikä ilmoittaa veroja. Kuitin se voi liittää myös kirjattuun tositteeseen.
          </p>
        </Osio>
      </section>
    </>
  );
}
