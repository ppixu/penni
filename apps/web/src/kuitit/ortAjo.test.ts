import { describe, expect, it } from 'vitest';
import { kaytaPaketoituaOnnxAjoa } from './ortAjo.js';

describe('kaytaPaketoituaOnnxAjoa', () => {
  it('poistaa transformers.js:n asettamat CDN-polut', () => {
    const onnx = {
      wasm: {
        wasmPaths: {
          mjs: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0/dist/ort-wasm-simd-threaded.asyncify.mjs',
          wasm: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0/dist/ort-wasm-simd-threaded.asyncify.wasm',
        } as unknown,
        proxy: false,
      },
    };
    kaytaPaketoituaOnnxAjoa(onnx);
    expect(onnx.wasm).toEqual({ proxy: false });
    expect('wasmPaths' in onnx.wasm).toBe(false);
  });

  it('sietää puuttuvan wasm-taustan', () => {
    expect(() => kaytaPaketoituaOnnxAjoa(undefined)).not.toThrow();
    expect(() => kaytaPaketoituaOnnxAjoa({})).not.toThrow();
  });
});
