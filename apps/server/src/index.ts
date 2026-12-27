import { createSqliteStorage } from '@penni/storage-sqlite';
import { lueKuuntelu } from './kuuntelu.js';
import { luoPalvelin } from './palvelin.js';

export { luoPalvelin } from './palvelin.js';
export type { PalvelinOptions } from './palvelin.js';
export { TUNNISTE_OTSAKE } from './paikallinenSuoja.js';
export type { PaikallinenSuoja } from './paikallinenSuoja.js';

/** Bootstrap: a self-hostable local-first server on storage-sqlite. HOST / PORT / PENNI_DB / PENNI_LAHDEKOODI_URL from env. */
function kaynnista(): void {
  const { host, port, varoitus } = lueKuuntelu(process.env);
  const tiedosto = process.env.PENNI_DB;
  const storage = createSqliteStorage({}, tiedosto ? { tiedosto } : {});
  const lahdekoodiUrl = process.env.PENNI_LAHDEKOODI_URL;
  const app = luoPalvelin(storage, { logger: true, ...(lahdekoodiUrl ? { lahdekoodiUrl } : {}) });

  if (varoitus) app.log.warn(varoitus);
  app
    .listen({ port, host })
    .then((osoite) => app.log.info(`Penni-palvelin kuuntelee: ${osoite}`))
    .catch((virhe) => {
      app.log.error(virhe);
      process.exit(1);
    });
}

// Run the bootstrap only when launched directly (node dist/index.js); importing the package as a
// library (e.g. the web conformance harness importing luoPalvelin) must NOT bind a socket.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  kaynnista();
}
