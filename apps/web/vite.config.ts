import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const COOP_COEP_HEADERS: Record<string, string> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

function crossOriginIsolationPlugin(): Plugin {
  return {
    name: 'cross-origin-isolation-headers',
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [key, value] of Object.entries(COOP_COEP_HEADERS)) {
          res.setHeader(key, value);
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [key, value] of Object.entries(COOP_COEP_HEADERS)) {
          res.setHeader(key, value);
        }
        next();
      });
    },
  };
}

function stripOversizedAsyncifyWasmPlugin(): Plugin {
  const ortCdnAsyncify =
    '"https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.asyncify.wasm"';
  return {
    name: 'strip-oversized-ort-asyncify-wasm',
    transform(code, id) {
      if (id.includes('transformers') || id.includes('onnxruntime-web')) {
        if (code.includes('ort-wasm-simd-threaded.asyncify.wasm')) {
          return code.replace(
            /new URL\((["'])ort-wasm-simd-threaded\.asyncify\.wasm\1\s*,\s*import\.meta\.url\)\.href/g,
            ortCdnAsyncify,
          );
        }
      }
      return null;
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss(), crossOriginIsolationPlugin(), stripOversizedAsyncifyWasmPlugin()],
  server: {
    headers: COOP_COEP_HEADERS,
  },
  preview: {
    headers: COOP_COEP_HEADERS,
  },
  worker: {
    format: 'es',
    plugins: () => [stripOversizedAsyncifyWasmPlugin()],
  },
  optimizeDeps: {
    exclude: ['manifold-3d', '@mlc-ai/web-llm', '@wllama/wllama', '@huggingface/transformers'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4096,
  },
});
