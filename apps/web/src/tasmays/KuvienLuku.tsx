import { Button } from '@/components/ui/button';
import { LUPAKYSYMYS, LUPANAPPI } from '@/kuitit/KuitinLukuIlmoitus';
import type { KuvienLukuTila } from './useKuvakuitit.js';

/** Kuvakuittien luvun tila yhtenä rivinä: edistyminen tai se, mitä luku odottaa käyttäjältä. */
export function KuvienLuku({ tila, onJatka }: { tila: KuvienLukuTila; onJatka: () => void }) {
  const luokka = 'px-[22px] py-2 text-[12.5px] text-[var(--text-muted)]';
  const kysymys = (teksti: string, nappi: string) => (
    <div className={`flex flex-wrap items-center gap-3 ${luokka}`}>
      <span>{teksti}</span>
      <Button size="compact" variant="sec" type="button" onClick={onJatka}>
        {nappi}
      </Button>
    </div>
  );
  switch (tila.vaihe) {
    case 'tarvitseeLuvan':
      return kysymys(LUPAKYSYMYS, LUPANAPPI);
    case 'latausEpaonnistui':
      return kysymys('Lukumallin lataus epäonnistui.', 'Yritä uudelleen');
    case 'ladataanMallia':
      return (
        <output className={`block ${luokka}`}>
          Ladataan lukumallia… {Math.round(tila.osuus * 100)} %
        </output>
      );
    case 'luetaan':
      return (
        <output className={`block ${luokka}`}>
          Luetaan kuvia {tila.nro}/{tila.yhteensa}
        </output>
      );
    case 'eiGpu':
      return <p className={luokka}>Tämä laite ei pysty lukemaan kuvakuitteja automaattisesti.</p>;
    default:
      return null;
  }
}
