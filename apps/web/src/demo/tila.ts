/**
 * Julkinen selaindemo (`vite --mode demo`, ks. `demo:build`): sama sovellus muistissa olevalla
 * demokirjanpidolla. Mitään ei tallenneta eikä lähetetä minnekään — sivun lataus palauttaa demon.
 * `VITE_PENNI_DEMO=1` kytkee saman tilan muissakin build-moodeissa.
 */
export const DEMO = import.meta.env.MODE === 'demo' || import.meta.env.VITE_PENNI_DEMO === '1';

/**
 * Demon "tänään": aineiston viimeinen päivä. Kaikki tositteet ovat takana, tilikausi 2026 on
 * kesken ja Q3:n alv on ilmoittamatta mutta ei myöhässä (eräpäivä 12.11.2026).
 */
export const DEMO_PAIVA = '2026-10-31';

/** Penni-sivusto, jonne demosta palataan. */
export const KOTISIVU = 'https://penni.pro/';
