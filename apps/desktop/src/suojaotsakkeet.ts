import { MALLI_SKEEMA } from '@penni/engine';

/**
 * Työpöydän sivun sisältökäytäntö: vain se, mitä sovellus todella käyttää.
 *
 * - `wasm-unsafe-eval`: kuittien lukumallin ajo (onnxruntime); JavaScriptin eval on kielletty.
 * - `style-src 'unsafe-inline'`: kirjastot (valintalistat, dialogit) lisäävät <style>-elementtejä.
 * - `connect-src`: kirjan API, wasm-tiedostot ja pääprosessin mallivälimuisti. Ei verkkoon.
 * - `blob:` kuvissa ja kehyksissä: liitteiden esikatselu.
 */
const SISALTOKAYTANTO = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  `connect-src 'self' ${MALLI_SKEEMA}:`,
  'frame-src blob:',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Kirjan palvelimen jokaiseen vastaukseen lisättävät otsakkeet. */
export const SUOJAOTSAKKEET: Readonly<Record<string, string>> = {
  'content-security-policy': SISALTOKAYTANTO,
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
