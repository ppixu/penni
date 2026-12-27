import { PalkkaAjoVirhe } from '@/palkat/palkkaAjoTiedot';
import { PalkatVirhe } from '@penni/palkat';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

const LINKKI = 'font-semibold underline';

/** Tiedoston muodostuksen virhe käyttäjälle, linkki sinne, mistä puute korjataan. */
export function tiedostoVirhe(e: unknown): ReactNode {
  if (e instanceof PalkkaAjoVirhe && e.koodi === 'YTUNNUS') {
    return (
      <>
        {e.message}{' '}
        <Link to="/asetukset" className={LINKKI}>
          Kirjan asetukset
        </Link>
      </>
    );
  }
  if (e instanceof PalkkaAjoVirhe && e.koodi === 'YHTEYSHENKILO') {
    return (
      <>
        {e.message}{' '}
        <Link to="/palkat/asetukset" className={LINKKI}>
          Palkka-asetukset
        </Link>
      </>
    );
  }
  if (e instanceof PalkkaAjoVirhe && (e.koodi === 'XML_MUUTTUNUT' || e.koodi === 'LAHETETTY')) {
    return e.message;
  }
  if (e instanceof PalkatVirhe || e instanceof PalkkaAjoVirhe) {
    return (
      <>
        {e.message} Tarkista{' '}
        <Link to="/palkat/tyontekijat" className={LINKKI}>
          työntekijät
        </Link>{' '}
        ja{' '}
        <Link to="/palkat/asetukset" className={LINKKI}>
          palkka-asetukset
        </Link>
        .
      </>
    );
  }
  return e instanceof Error && e.message ? e.message : 'Tiedoston muodostus epäonnistui.';
}
