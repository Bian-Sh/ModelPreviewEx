import { defineConfig } from 'vite';

// Production build emits a self-contained bundle using relative paths,
// so the shell extension can load it via file:// / virtual host mapping.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
