import { defineConfig } from 'vite';
import { threeLoaderLifecycle } from './patches/three-loader-lifecycle.js';

// Production build emits a self-contained bundle using relative paths,
// so the shell extension can load it via file:// / virtual host mapping.
export default defineConfig({
  base: './',
  plugins: [threeLoaderLifecycle(), {
    name: 'preview-content-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self' https://model.local data: blob:; img-src 'self' https://model.local data: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'",
      } }],
    },
  }],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
