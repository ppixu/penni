import { useInit } from '@/app/kysely';
import { AppShell } from '@/components/shell/AppShell';
import { TopBar } from '@/components/shell/TopBar';
import { usePalkatKaytossa } from '@/components/shell/palkatKaytossa';
import { ToistoAjo } from '@/laskutus/ToistoAjo';
import { useKirjattavat } from '@/tarkistettavat/useTarkistettavat';
import { PiilotetutTilitKonteksti } from '@/tilikartta/PiilotetutTilit';
import { TiliValintaKonteksti } from '@/tilikartta/TiliValinta';
import { useTilienKaytto } from '@/tilikartta/tilinakyma';
import { PIILOTETUT_AVAIN, SUOSIKIT_AVAIN, lueTiliLista } from '@/tilikartta/tilisuosio';
import { ValittuTilikausiKonteksti, useTilikausiValinta } from '@/tilikausi/valittuTilikausi';
import type { KpClient } from '@penni/asiakas';
import type { QueryClient } from '@tanstack/react-query';
import { Link, Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import { useMemo } from 'react';

export interface RouterContext {
  client: KpClient;
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
  notFoundComponent: SivuaEiLoydy,
});

function SivuaEiLoydy() {
  return (
    <>
      <TopBar otsikko="Sivua ei löydy" />
      <p className="px-[22px] py-5 text-[13px] text-[var(--text-muted)]">
        Osoite on väärä tai sivu on siirtynyt.{' '}
        <Link to="/" className="text-[var(--accent)] hover:underline">
          Avaa Kojelauta
        </Link>
      </p>
    </>
  );
}

function RootComponent() {
  const { data } = useInit();
  const kirjanpito = data?.asetukset.Nimi ?? 'Penni';
  const tilikausi = useTilikausiValinta(data?.tilikaudet, data?.asetukset.TilitPaatetty);
  const palkat = usePalkatKaytossa();
  const kirjattavia = useKirjattavat(tilikausi.kausi).rivit.length;
  const piilotilit = data?.asetukset[PIILOTETUT_AVAIN];
  const piilotetut = useMemo(() => lueTiliLista(piilotilit), [piilotilit]);
  const suosikkitilit = data?.asetukset[SUOSIKIT_AVAIN];
  const kaytto = useTilienKaytto(tilikausi);
  const tiliValinta = useMemo(
    () => ({ suosikit: lueTiliLista(suosikkitilit), kaytto }),
    [suosikkitilit, kaytto],
  );
  return (
    <ValittuTilikausiKonteksti.Provider value={tilikausi}>
      <PiilotetutTilitKonteksti.Provider value={piilotetut}>
        <TiliValintaKonteksti.Provider value={tiliValinta}>
          <AppShell kirjanpito={kirjanpito} palkat={palkat} kirjattavia={kirjattavia}>
            <Outlet />
            <ToistoAjo />
          </AppShell>
        </TiliValintaKonteksti.Provider>
      </PiilotetutTilitKonteksti.Provider>
    </ValittuTilikausiKonteksti.Provider>
  );
}
