import { useInit, useSaldot, useTositteet } from '@/app/kysely';
import { TopBar } from '@/components/shell/TopBar';
import { buttonVariants } from '@/components/ui/button';
import { paikallinenTanaan } from '@/lib/tanaan';
import { KuukausiIlmoitukset, type KuukausiTiedot } from '@/palkat/KuukausiIlmoitukset';
import { PalkatLista } from '@/palkat/PalkatLista';
import { VanhentuneetPidatykset } from '@/palkat/VanhentuneetPidatykset';
import {
  eraSaldot,
  ilmoituksettomatKuukaudet,
  kohdistetutMaksut,
  kuukaudenSava,
  kuukausiPaivasta,
  kuukausiTekstina,
  kuukausiyhteenvedot,
  maksuehdokkaat,
} from '@/palkat/kuukausiyhteenveto';
import { KENTTA_LUOKKA, LABEL_LUOKKA } from '@/palkat/lomakeLuokat';
import { paivaksi, palkkaAjotTositteista } from '@/palkat/palkkaAjoTiedot';
import {
  useErillisilmoitukset,
  usePalkatAsetukset,
  useTyontekijat,
} from '@/palkat/usePalkatAsetukset';
import { TositeTyyppi } from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';

export const Route = createFileRoute('/palkat/')({ component: Palkat });

/** Koko kirjan kirjatut tositteet: erien saldoihin tarvitaan myös maksut. */
const KAIKKI_KIRJATUT = {};
/** Luonnoksena oleva maksu: varoitetaan ennen uuden kirjaamista. */
const LUONNOKSET = { bucket: 'luonnos' } as const;
const EI_TOSITTEITA: never[] = [];

function Palkat() {
  const { data: init } = useInit();
  const { data: ladatut } = useTositteet(KAIKKI_KIRJATUT);
  const tositteet = ladatut ?? EI_TOSITTEITA;
  const { data: ladatutLuonnokset } = useTositteet(LUONNOKSET);
  const luonnokset = ladatutLuonnokset ?? EI_TOSITTEITA;
  const { asetukset, palkkatiliLuonnos } = usePalkatAsetukset();
  const { tyontekijat } = useTyontekijat();
  const { merkinnat, virhe: merkintaVirhe, merkitse, peru } = useErillisilmoitukset();
  const [lisakuukaudet, setLisakuukaudet] = useState<readonly string[]>([]);
  const tanaan = paikallinenTanaan();

  const { TL: tyelTili, TT: tvrTili } = palkkatiliLuonnos;
  const { data: tyelSaldo } = useSaldot({ pvm: tanaan, tili: tyelTili ?? 0 }, !!tyelTili);
  const { data: tvrSaldo } = useSaldot({ pvm: tanaan, tili: tvrTili ?? 0 }, !!tvrTili);
  const tyel = (tyelSaldo?.get(tyelTili ?? 0) ?? 0) as Cents;
  const tvr = (tvrSaldo?.get(tvrTili ?? 0) ?? 0) as Cents;

  const ajot = useMemo(() => palkkaAjotTositteista(tositteet), [tositteet]);
  const kuukaudet = useMemo<KuukausiTiedot[]>(() => {
    const ajoIdt = new Set(ajot.map((a) => a.id));
    const ehdokkaat = maksuehdokkaat(tositteet, luonnokset);
    return kuukausiyhteenvedot(
      tositteet,
      eraSaldot(tositteet),
      merkinnat,
      { tyel, tvr },
      lisakuukaudet,
    ).map((yhteenveto) => {
      const {
        kuukausi,
        erillisilmoitusLahetetty: lahetetty,
        erillisilmoitusSava: ilmoitettu,
      } = yhteenveto;
      return {
        yhteenveto,
        // Vanhassa merkinnässä ei ole summaa: verrataan tallennuspäiviä.
        muuttunut:
          lahetetty !== undefined &&
          (ilmoitettu !== undefined
            ? ilmoitettu !== kuukaudenSava(ajot, kuukausi)
            : ajot.some(
                (a) =>
                  kuukausiPaivasta(a.pvm) === kuukausi && paivaksi(a.palkka.laskettu) > lahetetty,
              )),
        kirjatutMaksut: ehdokkaat.get(kuukausi) ?? [],
        kohdistetutMaksut: kohdistetutMaksut(tositteet, kuukausi),
        ilmanLaskentaa: tositteet.filter(
          (t) =>
            t.tyyppi === TositeTyyppi.PALKKA &&
            !ajoIdt.has(t.id) &&
            kuukausiPaivasta(t.pvm) === kuukausi,
        ).length,
      };
    });
  }, [tositteet, luonnokset, ajot, merkinnat, tyel, tvr, lisakuukaudet]);
  const palkattomat = useMemo(
    () =>
      ilmoituksettomatKuukaudet(tositteet, merkinnat, tanaan).filter(
        (k) => !lisakuukaudet.includes(k),
      ),
    [tositteet, merkinnat, tanaan, lisakuukaudet],
  );
  const ilmanLaskentaa =
    tositteet.filter((t) => t.tyyppi === TositeTyyppi.PALKKA).length - ajot.length;
  const velat = kuukaudet[0]?.yhteenveto;

  return (
    <>
      <TopBar
        otsikko="Palkat"
        toiminnot={
          <>
            <Link
              to="/palkat/asetukset"
              className={buttonVariants({ variant: 'sec', size: 'compact' })}
            >
              Palkka-asetukset
            </Link>
            <Link
              to="/palkat/tyontekijat"
              className={buttonVariants({ variant: 'sec', size: 'compact' })}
            >
              Työntekijät
            </Link>
            <Link to="/palkat/uusi" className={buttonVariants({ size: 'compact' })}>
              Uusi palkanmaksu
            </Link>
          </>
        }
      />
      <section
        aria-label="palkat"
        className="flex flex-1 flex-col gap-6 overflow-auto px-[22px] py-5"
      >
        {!init || !ladatut || !ladatutLuonnokset ? (
          <p className="text-[13.5px] text-[var(--text-muted)]">Ladataan…</p>
        ) : (
          <>
            {merkintaVirhe && (
              <p role="alert" className="text-[12.5px] text-[var(--danger)]">
                {merkintaVirhe}
              </p>
            )}
            <VanhentuneetPidatykset ajot={ajot} tyontekijat={tyontekijat} />
            {ajot.length > 0 ? (
              <PalkatLista ajot={ajot} tanaan={tanaan} />
            ) : (
              <div className="flex max-w-2xl flex-col gap-2 text-[13.5px] text-[var(--text-muted)]">
                <p>
                  Ei vielä palkanmaksuja.{' '}
                  {tyontekijat.length === 0
                    ? 'Lisää ensin työntekijä ja tarkista palkka-asetukset. Sen jälkeen voit tehdä palkanmaksun.'
                    : 'Aloita kohdasta Uusi palkanmaksu.'}
                </p>
                {ilmanLaskentaa > 0 && (
                  <p>
                    Kirjanpidossa on {ilmanLaskentaa}{' '}
                    {ilmanLaskentaa === 1 ? 'palkkatosite' : 'palkkatositetta'} ilman
                    palkkalaskentaa. {ilmanLaskentaa === 1 ? 'Se löytyy' : 'Ne löytyvät'}{' '}
                    <Link to="/tositteet" className="underline">
                      tositteista
                    </Link>
                    .
                  </p>
                )}
              </div>
            )}

            {velat && ajot.length > 0 && (tyelTili || tvrTili) && (
              <section aria-label="Vakuutusmaksuvelat" className="flex flex-col gap-1 text-[13px]">
                <h2 className="text-[15px] font-[650]">Vakuutusmaksuvelat</h2>
                {tyelTili && (
                  <p className="tabular-nums">
                    TyEL-maksut (tili {tyelTili}){' '}
                    <span className="font-semibold">{muotoileEuro(velat.tyelVelka)}</span>
                  </p>
                )}
                {tvrTili && (
                  <p className="tabular-nums">
                    Työttömyysvakuutusmaksut (tili {tvrTili}){' '}
                    <span className="font-semibold">{muotoileEuro(velat.tvrVelka)}</span>
                  </p>
                )}
                <p className="text-[12px] text-[var(--text-muted)]">
                  Saldot {muotoilePvm(tanaan)}. Kirjaa vakuutusyhtiön lasku ostolaskuna näitä tilejä
                  vastaan.
                </p>
              </section>
            )}

            <KuukausiIlmoitukset
              kuukaudet={kuukaudet}
              viite={asetukset.omaVeroViite}
              tanaan={tanaan}
              onMerkitse={
                merkintaVirhe ? undefined : (k, sava) => merkitse(k, { pvm: tanaan, sava })
              }
              onPeru={merkintaVirhe ? undefined : peru}
            />

            {palkattomat.length > 0 && (
              <div className="flex max-w-2xl flex-col gap-2 border-t border-[var(--border)] pt-4">
                <label className={`${LABEL_LUOKKA} w-[260px] max-w-full`}>
                  Kuukausi ilman palkanmaksua
                  <select
                    aria-label="Kuukausi ilman palkanmaksua"
                    value=""
                    onChange={(e) => {
                      const valittu = e.target.value;
                      if (valittu) setLisakuukaudet((l) => [...l, valittu]);
                    }}
                    className={KENTTA_LUOKKA}
                  >
                    <option value="">Valitse kuukausi</option>
                    {palkattomat.map((k) => (
                      <option key={k} value={k}>
                        {kuukausiTekstina(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Työnantajarekisteriin kuuluva työnantaja antaa erillisilmoituksen myös
                  kuukaudelta, jolta ei maksettu palkkaa.
                </p>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
