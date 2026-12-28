import { app } from 'electron';
import { komentorivinArgumentit } from './komentorivi.js';

/**
 * Sovelluksen aloituspiste. Komentorivikäyttö ratkaistaan ennen kuin paa.ts ladataan, joten
 * asetuksia, kirjaa, protokollaa tai ikkunaa ei silloin kosketa. Electron odottaa tätä moduulia
 * ennen 'ready'-tapahtumaa: komentorivillä siihen ei koskaan päästä, eikä Chromium käynnisty.
 */
const argumentit = komentorivinArgumentit(process.argv, {
  kehitys: process.defaultApp === true,
  mas: process.mas === true,
});

async function ajaKomento(argv: string[]): Promise<boolean> {
  const { onkoKomento, suorita } = await import('@penni/cli/suorita');
  if (!onkoKomento(argv[0] ?? '')) return false;
  // Ei kuvaketta Dockiin eikä valikkoriviä.
  if (process.platform === 'darwin') app.setActivationPolicy('prohibited');
  let koodi = 1;
  try {
    koodi = await suorita(argv, {
      stdout: (s) => process.stdout.write(s),
      stderr: (s) => process.stderr.write(s),
    });
  } catch (virhe) {
    process.stderr.write(`${virhe instanceof Error ? virhe.message : String(virhe)}\n`);
  }
  // app.exit ei odota putkeen kirjoitusta: tyhjä kirjoitus valmistuu vasta edellisten jälkeen.
  await new Promise<void>((valmis) => process.stdout.write('', () => valmis()));
  app.exit(koodi);
  return true;
}

if (argumentit === null || !(await ajaKomento(argumentit))) await import('./paa.js');
