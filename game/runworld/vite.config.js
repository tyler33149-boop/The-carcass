import { defineConfig } from 'vite';

// RUN.world serves the game from a subfolder, so every path in the build must be relative.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2022' },   // es2022 for top-level await in main.js
});
