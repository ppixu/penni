import { Linkkilaatat, type Linkkilaatta } from '@/components/Linkkilaatat';
import { onkoTasmaysSilta } from '@/tasmays/silta';
import { FileSpreadsheet, Landmark, ReceiptText, Sparkles } from 'lucide-react';

const TILIOTE: Linkkilaatta = {
  to: '/tasmays',
  otsikko: 'Tuo tiliote',
  teksti: 'Kuukauden tapahtumat kerralla',
  ikoni: Landmark,
};
const MUUT: Linkkilaatta[] = [
  {
    to: '/tositteet/uusi',
    otsikko: 'Lisää kuitti',
    teksti: 'Penni lukee tiedot puolestasi',
    ikoni: ReceiptText,
  },
  {
    to: '/myyntilaskut/uusi',
    otsikko: 'Tee lasku',
    teksti: 'Lasku asiakkaalle',
    ikoni: FileSpreadsheet,
  },
  {
    to: '/tekoaly',
    otsikko: 'Oma tekoäly',
    teksti: 'Claude tai Codex tekee luonnokset',
    ikoni: Sparkles,
  },
];

/** Kojelaudan ylin rivi: se, mitä Pennillä useimmin tehdään. */
export function Paatoiminnot() {
  // Tiliote luetaan levyltä, joten selaimessa sitä ei tarjota.
  return (
    <Linkkilaatat
      nimi="Päätoiminnot"
      laatat={onkoTasmaysSilta() ? [TILIOTE, ...MUUT] : MUUT}
      className="mb-4"
    />
  );
}
