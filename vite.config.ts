import { defineConfig } from 'vite';

// Jeu 100 % navigateur (pas de serveur) : chemins relatifs pour marcher aussi sous
// /pixels-racing/ sur GitHub Pages.
export default defineConfig({
  root: 'src',
  publicDir: 'public',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: true, port: 5173 },
});
