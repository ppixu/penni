/**
 * transformers.js asettaa tuonnissa onnxruntimen `wasm.wasmPaths`-polut jsDelivr-CDN:ään
 * (`https://cdn.jsdelivr.net/npm/onnxruntime-web@<versio>/dist/`), jolloin päättelyn ajonaikainen
 * JS- ja WASM-koodi ladattaisiin verkosta joka kerta. Se olisi ladattua suoritettavaa koodia
 * (Mac App Store, ohje 2.5.2) ja vuotaisi IP-osoitteen kolmannelle osapuolelle. Penni käyttää
 * transformers.js:n valitsemaa `onnxruntime-web/webgpu`-pakettia, johon WASM-tehdas on upotettu
 * ja jonka `.wasm`-tiedoston Vite kopioi buildiin (`new URL(…, import.meta.url)`): kun polut
 * poistetaan, onnxruntime käyttää niitä eikä verkkoa.
 *
 * Kutsuttava ennen ensimmäistä InferenceSessionia (onnxruntime lukee polut alustuksessa).
 */
export function kaytaPaketoituaOnnxAjoa(
  onnx: { wasm?: { wasmPaths?: unknown } } | undefined,
): void {
  // biome-ignore lint/performance/noDelete: onnxruntime tutkii, onko avain olemassa, joten se on poistettava eikä asetettava undefinediksi.
  if (onnx?.wasm) delete onnx.wasm.wasmPaths;
}
