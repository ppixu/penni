import { Button } from '@/components/ui/button';
import { onkoTasmaysSilta } from '@/tasmays/silta';
import { onkoTyopoyta } from '@/tuonti/silta';
import { Link } from '@tanstack/react-router';

interface Askel {
  otsikko: string;
  teksti: string;
  nappi: string;
  to: string;
}

const TILIOTE: Askel = {
  otsikko: 'Tuo tiliote',
  teksti:
    'Lataa kuukauden tiliote verkkopankista. Penni tekee tapahtumista luonnokset ja etsii ostoille kuitit.',
  nappi: 'Tuo tiliote',
  to: '/tasmays',
};
const KUITTI: Askel = {
  otsikko: 'Kirjaa yksi kuitti',
  teksti: 'Pudota kuitti uudelle tositteelle. Penni lukee sen ja täyttää kentät puolestasi.',
  nappi: 'Uusi tosite',
  to: '/tositteet/uusi',
};
const KITSAS: Askel = {
  otsikko: 'Jatka Kitsaksesta',
  teksti: 'Tuo vanha kirjanpitosi tilikarttoineen ja tositteineen.',
  nappi: 'Tuo Kitsas-kirjanpito',
  to: '/tuonti',
};

const TEKOALY: Askel = {
  otsikko: 'Käytä omaa tekoälyäsi',
  teksti: 'Claude tai Codex voi tehdä luonnokset, ja sinä kirjaat ne. Täysin vapaaehtoista.',
  nappi: 'Yhdistä tekoäly',
  to: '/tekoaly',
};

/** Kojelauta, kun kirjassa ei ole vielä mitään: nollien sijaan se, mistä aloittaa. */
export function Aloitus() {
  // Tiliotteen ja Kitsaksen tuonti lukevat levyltä, joten selaimessa niitä ei tarjota.
  const askeleet = [
    ...(onkoTasmaysSilta() ? [TILIOTE] : []),
    KUITTI,
    ...(onkoTyopoyta() ? [KITSAS] : []),
    TEKOALY,
  ];
  return (
    <div className="max-w-[640px]">
      <h2 className="text-[20px] font-[650] tracking-[-0.3px]">Mistä aloitetaan?</h2>
      <ul className="mt-2 divide-y divide-[var(--border)]">
        {askeleet.map((a, i) => (
          <li
            key={a.to}
            className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-3 py-5 puhelin:grid-cols-1"
          >
            <div>
              <h3 className="text-[15px] font-semibold">{a.otsikko}</h3>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">{a.teksti}</p>
            </div>
            <Button
              asChild
              variant={i === 0 ? 'pri' : 'sec'}
              className="puhelin:justify-self-start"
            >
              <Link to={a.to}>{a.nappi}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
